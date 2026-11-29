import {
  context,
  metrics,
  ROOT_CONTEXT,
  SpanKind,
  trace,
} from '@opentelemetry/api';
import { logs, SeverityNumber } from '@opentelemetry/api-logs';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http';
import { NodeSDK, tracing } from '@opentelemetry/sdk-node';
import { BatchLogRecordProcessor } from '@opentelemetry/sdk-logs';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import type { NextFunction, Request, Response } from 'express';

export type BrowserEvent =
  | { type: 'page_load'; durationMs: number }
  | { type: 'runtime_error' | 'unhandled_rejection' };

let sdk: NodeSDK | undefined;

export function startTelemetry(): boolean {
  if (process.env.OTEL_SDK_DISABLED?.toLowerCase() === 'true') return false;
  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  const headers = process.env.OTEL_EXPORTER_OTLP_HEADERS;
  if (!endpoint && !headers) return false;
  if (!endpoint || !headers) {
    throw new Error(
      'Both OTEL_EXPORTER_OTLP_ENDPOINT and OTEL_EXPORTER_OTLP_HEADERS are required',
    );
  }
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error('Invalid OTEL_EXPORTER_OTLP_ENDPOINT');
  }
  if (
    (url.protocol !== 'https:' &&
      !(
        url.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      )) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      'OTLP endpoint must be HTTPS, or HTTP on localhost, without credentials, query or fragment',
    );
  }
  const parsedHeaders = new URLSearchParams(headers.replace(/,/g, '&'));
  const authorization = [...parsedHeaders.entries()].filter(
    ([key]) => key.toLowerCase() === 'authorization',
  );
  if (
    authorization.length !== 1 ||
    !authorization[0][1].trim() ||
    parsedHeaders.size !== 1
  ) {
    throw new Error(
      'OTEL_EXPORTER_OTLP_HEADERS must contain only an encoded Authorization header',
    );
  }
  const exporterHeaders = { Authorization: authorization[0][1] };
  const base = url.toString().replace(/\/+$/, '');
  const options = { headers: exporterHeaders, timeoutMillis: 5000 };
  sdk = new NodeSDK({
    serviceName: process.env.OTEL_SERVICE_NAME || 'ool-be',
    autoDetectResources: false,
    textMapPropagator: new W3CTraceContextPropagator(),
    spanProcessors: [
      new tracing.BatchSpanProcessor(
        new OTLPTraceExporter({ ...options, url: `${base}/v1/traces` }),
        {
          maxQueueSize: 512,
          maxExportBatchSize: 128,
          scheduledDelayMillis: 5000,
        },
      ),
    ],
    metricReaders: [
      new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter({
          ...options,
          url: `${base}/v1/metrics`,
        }),
        exportIntervalMillis: 60000,
        exportTimeoutMillis: 5000,
        cardinalityLimits: { default: 100 },
      }),
    ],
    logRecordProcessors: [
      new BatchLogRecordProcessor(
        new OTLPLogExporter({ ...options, url: `${base}/v1/logs` }),
        {
          maxQueueSize: 512,
          maxExportBatchSize: 128,
          scheduledDelayMillis: 5000,
        },
      ),
    ],
  });
  sdk.start();
  return true;
}

export function telemetryEnabled(): boolean {
  return sdk !== undefined;
}

export async function shutdownTelemetry(): Promise<void> {
  if (sdk) {
    const active = sdk;
    sdk = undefined;
    await active.shutdown();
  }
}

const propagator = new W3CTraceContextPropagator();
const knownMethods = new Set([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
]);

export function telemetryMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (!sdk || req.path === '/telemetry/browser') {
    next();
    return;
  }
  const parent = propagator.extract(
    ROOT_CONTEXT,
    { traceparent: req.headers.traceparent },
    {
      get: (carrier, key) =>
        key === 'traceparent' ? carrier.traceparent : undefined,
      keys: (carrier) => Object.keys(carrier),
    },
  );
  const method = knownMethods.has(req.method) ? req.method : '_OTHER';
  const tracer = trace.getTracer('ool-be');
  const span = tracer.startSpan(
    'HTTP request',
    {
      kind: SpanKind.SERVER,
      attributes: {
        'http.request.method': method,
        'telemetry.origin': 'backend',
      },
    },
    parent,
  );
  const active = trace.setSpan(parent, span);
  const started = process.hrtime.bigint();
  let ended = false;
  const finish = () => {
    if (ended) return;
    ended = true;
    const status = res.statusCode;
    const attributes = {
      'http.request.method': method,
      'http.response.status_code': status,
      'telemetry.origin': 'backend',
    };
    span.setAttribute('http.response.status_code', status);
    const meter = metrics.getMeter('ool-be');
    meter.createCounter('http.server.requests').add(1, attributes);
    meter
      .createHistogram('http.server.request.duration', { unit: 's' })
      .record(Number(process.hrtime.bigint() - started) / 1e9, attributes);
    logs.getLogger('ool-be').emit({
      body: 'HTTP request completed',
      severityNumber: SeverityNumber.INFO,
      attributes,
      context: active,
    });
    span.end();
  };
  res.once('finish', finish);
  res.once('close', finish);
  context.with(active, next);
}

export function recordBrowserEvents(events: BrowserEvent[]): void {
  const meter = metrics.getMeter('ool-browser');
  const tracer = trace.getTracer('ool-browser');
  const logger = logs.getLogger('ool-browser');
  for (const event of events) {
    const attributes = {
      'telemetry.origin': 'browser',
      'browser.event.type': event.type,
    };
    if (event.type === 'page_load') {
      const now = Date.now();
      const span = tracer.startSpan(
        'browser page load',
        {
          startTime: now - event.durationMs,
          attributes,
        },
        ROOT_CONTEXT,
      );
      meter
        .createHistogram('browser.page_load.duration', { unit: 'ms' })
        .record(event.durationMs, attributes);
      span.end(now);
    } else {
      meter.createCounter('browser.errors').add(1, attributes);
      logger.emit({
        body: 'Browser runtime error',
        severityNumber: SeverityNumber.ERROR,
        attributes,
        context: ROOT_CONTEXT,
      });
    }
  }
}
