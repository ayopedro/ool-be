import { Controller, Get, Logger, Module } from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { json } from 'express';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HttpExceptionFilter } from '../common/http-exception.filter';
import { ResponseInterceptor } from '../common/response.interceptor';
import {
  TelemetryController,
  parseBrowserEvents,
} from './telemetry.controller';
import {
  shutdownTelemetry,
  startTelemetry,
  telemetryMiddleware,
} from './telemetry';
import { OtelLogger } from './otel-logger';

@Controller()
class TestController {
  @Get('private/:id')
  get() {
    new Logger('Members').warn('Lookup took longer than expected');
    new Logger('RequestInterceptor').log('GET /private private@example.com');
    return { ok: true };
  }
}

@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60000, limit: 60 }])],
  controllers: [TelemetryController, TestController],
})
class TestModule {}

describe('telemetry', () => {
  let receiver: Server;
  let app: Awaited<ReturnType<typeof NestFactory.create>>;
  const exports: { path: string; auth: string | undefined; body: string }[] =
    [];
  const priorEndpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  const priorHeaders = process.env.OTEL_EXPORTER_OTLP_HEADERS;
  const priorDisabled = process.env.OTEL_SDK_DISABLED;

  beforeAll(async () => {
    delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
    delete process.env.OTEL_EXPORTER_OTLP_HEADERS;
    delete process.env.OTEL_SDK_DISABLED;
    expect(startTelemetry()).toBe(false);
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT = 'https://collector.example';
    expect(() => startTelemetry()).toThrow();
    process.env.OTEL_EXPORTER_OTLP_HEADERS = 'Authorization=Bearer%20test';
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT = 'http://collector.example';
    expect(() => startTelemetry()).toThrow();
    process.env.OTEL_SDK_DISABLED = 'TRUE';
    expect(startTelemetry()).toBe(false);
    delete process.env.OTEL_SDK_DISABLED;
    receiver = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        exports.push({
          path: req.url || '',
          auth: req.headers.authorization,
          body: Buffer.concat(chunks).toString(),
        });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{}');
      });
    });
    await new Promise<void>((resolve) =>
      receiver.listen(0, '127.0.0.1', resolve),
    );
    const port = (receiver.address() as AddressInfo).port;
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT = `http://127.0.0.1:${port}`;
    process.env.OTEL_EXPORTER_OTLP_HEADERS =
      'Authorization=Bearer%20test-secret';
    expect(startTelemetry()).toBe(true);
    app = await NestFactory.create(TestModule, { logger: false });
    app.use('/telemetry/browser', json({ limit: '16kb' }));
    app.useLogger(new OtelLogger({ logLevels: ['warn', 'log'] }));
    app.use(telemetryMiddleware);
    app.useGlobalFilters(new HttpExceptionFilter(new Logger()));
    app.useGlobalInterceptors(new ResponseInterceptor(app.get(Reflector)));
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await shutdownTelemetry();
    await new Promise<void>((resolve, reject) =>
      receiver.close((error) => (error ? reject(error) : resolve())),
    );
    if (priorEndpoint === undefined)
      delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
    else process.env.OTEL_EXPORTER_OTLP_ENDPOINT = priorEndpoint;
    if (priorHeaders === undefined)
      delete process.env.OTEL_EXPORTER_OTLP_HEADERS;
    else process.env.OTEL_EXPORTER_OTLP_HEADERS = priorHeaders;
    if (priorDisabled === undefined) delete process.env.OTEL_SDK_DISABLED;
    else process.env.OTEL_SDK_DISABLED = priorDisabled;
  });

  it('rejects unknown fields and invalid or unbounded values', () => {
    for (const body of [
      {},
      { events: [] },
      { events: Array(11).fill({ type: 'runtime_error' }) },
      { events: [{ type: 'page_load', durationMs: -1 }] },
      { events: [{ type: 'page_load', durationMs: 60001 }] },
      { events: [{ type: 'page_load', durationMs: 1.5 }] },
      { events: [{ type: 'runtime_error', message: 'private' }] },
      { events: [{ type: 'unknown' }] },
      { events: [{ type: 'runtime_error' }], url: 'private' },
    ])
      expect(() => parseBrowserEvents(body)).toThrow();
    expect(
      parseBrowserEvents({ events: [{ type: 'page_load', durationMs: 0 }] }),
    ).toEqual([{ type: 'page_load', durationMs: 0 }]);
  });

  it('accepts only small JSON batches and limits anonymous requests', async () => {
    await request(app.getHttpServer())
      .post('/telemetry/browser')
      .set(
        'traceparent',
        '00-33333333333333333333333333333333-4444444444444444-01',
      )
      .send({
        events: [
          { type: 'page_load', durationMs: 123 },
          { type: 'runtime_error' },
          { type: 'unhandled_rejection' },
        ],
      })
      .expect(204);
    await request(app.getHttpServer())
      .post('/telemetry/browser')
      .send({
        events: [{ type: 'runtime_error', message: 'private' }],
      })
      .expect(400);
    await request(app.getHttpServer())
      .post('/telemetry/browser')
      .set('content-type', 'text/plain')
      .send('not json')
      .expect(415);
    await request(app.getHttpServer())
      .post('/telemetry/browser')
      .set('content-type', 'application/json')
      .send(JSON.stringify({ events: [], padding: 'x'.repeat(17000) }))
      .expect(413)
      .expect((response) => expect(response.body.error.statusCode).toBe(413));
    for (let i = 0; i < 57; i++) {
      await request(app.getHttpServer())
        .post('/telemetry/browser')
        .send({ events: [{ type: 'runtime_error' }] })
        .expect(204);
    }
    await request(app.getHttpServer())
      .post('/telemetry/browser')
      .send({ events: [{ type: 'runtime_error' }] })
      .expect(429);
  });

  it('exports all signals without request or browser content', async () => {
    await request(app.getHttpServer())
      .get('/private/sensitive-id?email=private@example.com')
      .set('Authorization', 'Bearer private-token')
      .set(
        'traceparent',
        '00-11111111111111111111111111111111-2222222222222222-01',
      )
      .set('tracestate', 'vendor=private-tracestate')
      .expect(200);
    await shutdownTelemetry();
    expect(new Set(exports.map((item) => item.path))).toEqual(
      new Set(['/v1/traces', '/v1/metrics', '/v1/logs']),
    );
    expect(exports.every((item) => item.auth === 'Bearer test-secret')).toBe(
      true,
    );
    const output = exports.map((item) => item.body).join('\n');
    for (const name of [
      'HTTP request',
      'browser page load',
      'http.server.requests',
      'browser.page_load.duration',
      'browser.errors',
      'Lookup took longer than expected',
      'Browser runtime error',
    ]) {
      expect(output).toContain(name);
    }
    expect(output).toContain('11111111111111111111111111111111');
    const tracePayload = JSON.parse(
      exports.find((item) => item.path === '/v1/traces')!.body,
    ) as {
      resourceSpans: {
        scopeSpans: {
          spans: { name: string; traceId: string; parentSpanId?: string }[];
        }[];
      }[];
    };
    const spans = tracePayload.resourceSpans.flatMap((resource) =>
      resource.scopeSpans.flatMap((scope) => scope.spans),
    );
    const backendSpan = spans.find((span) => span.name === 'HTTP request');
    const browserSpan = spans.find((span) => span.name === 'browser page load');
    expect(backendSpan?.traceId).toBe('11111111111111111111111111111111');
    expect(backendSpan?.parentSpanId).toBe('2222222222222222');
    expect(browserSpan?.traceId).toBeDefined();
    expect(browserSpan?.traceId).not.toBe(backendSpan?.traceId);
    expect(browserSpan?.traceId).not.toBe('33333333333333333333333333333333');
    expect(browserSpan?.parentSpanId || '').toBe('');
    const logPayload = JSON.parse(
      exports.find((item) => item.path === '/v1/logs')!.body,
    ) as {
      resourceLogs: {
        scopeLogs: {
          logRecords: {
            body?: { stringValue?: string };
            traceId?: string;
            severityText?: string;
          }[];
        }[];
      }[];
    };
    const records = logPayload.resourceLogs.flatMap((resource) =>
      resource.scopeLogs.flatMap((scope) => scope.logRecords),
    );
    const appLog = records.find(
      (record) =>
        record.body?.stringValue === 'Lookup took longer than expected',
    );
    expect(appLog?.traceId).toBe(backendSpan?.traceId);
    expect(appLog?.severityText).toBe('WARN');
    // Grafana reads the level from this text: Nest's "LOG" would show as unknown.
    expect(
      records.find((record) =>
        record.body?.stringValue?.startsWith('GET /private'),
      )?.severityText,
    ).toBe('INFO');
    expect(
      records.find(
        (record) => record.body?.stringValue === 'Browser runtime error',
      )?.severityText,
    ).toBe('ERROR');
    expect(output).not.toContain('HTTP request completed');
    expect(output).toContain('GET /private p***@e***.com');
    for (const secret of [
      'private@example.com',
      'private-token',
      'sensitive-id',
      'test-secret',
      'private-tracestate',
    ]) {
      expect(output).not.toContain(secret);
    }
  });

  it('rejects browser ingestion while telemetry is disabled', async () => {
    const disabledApp = await NestFactory.create(TestModule, { logger: false });
    await disabledApp.init();
    try {
      await request(disabledApp.getHttpServer())
        .post('/telemetry/browser')
        .send({ events: [{ type: 'runtime_error' }] })
        .expect(503);
    } finally {
      await disabledApp.close();
    }
  });
});
