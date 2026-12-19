import { ConfigService } from '@nestjs/config';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/configuration';
import type { PrismaService } from '../database/prisma.service';
import { AuthEmailSettingsService } from './auth-email-settings.service';
import { MessagingService } from './messaging.service';
import { authenticationEmailHtml } from './email-templates';
import { MessageProvider } from './message-provider.enum';
import { NewsletterEmailSettingsService } from './newsletter-email-settings.service';

describe('Resend HTTP delivery', () => {
  let server: Server;
  let endpoint: string;
  let status = 200;
  let disconnect = false;
  const requests: { authorization: string | undefined; body: string }[] = [];
  const nativeFetch = globalThis.fetch;
  const message = {
    to: 'recipient@example.test',
    subject: 'Verify',
    text: 'Code 123456',
  };

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        requests.push({ authorization: req.headers.authorization, body });
        if (disconnect) req.socket.destroy();
        else
          res
            .writeHead(status, { 'content-type': 'application/json' })
            .end('{}');
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/emails`;
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      if (url !== 'https://api.resend.com/emails')
        throw new Error('Unexpected external request');
      return nativeFetch(endpoint, init);
    });
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  });

  it('sends authenticated JSON over HTTP and surfaces rejection and lost responses', async () => {
    const config = new ConfigService({
      messaging: {
        provider: MessageProvider.Resend,
        from: 'sender@example.test',
        apiKey: 'key',
        resendApiKey: 'key',
        encryptionKey: '',
      },
    }) as ConfigService<AppConfig, true>;
    const prisma = {
      authEmailSettings: { findUnique: vi.fn().mockResolvedValue(null) },
      newsletterEmailSettings: { findUnique: vi.fn().mockResolvedValue(null) },
    };
    const service = new MessagingService(
      config,
      new AuthEmailSettingsService(prisma as unknown as PrismaService, config),
      new NewsletterEmailSettingsService(
        prisma as unknown as PrismaService,
        config,
      ),
    );
    await service.sendAuth(message);
    expect(requests[0]).toEqual({
      authorization: 'Bearer key',
      body: JSON.stringify({ from: 'sender@example.test', ...message }),
    });
    status = 401;
    await expect(service.sendAuth(message)).rejects.toThrow(
      'Resend authentication email delivery failed',
    );
    status = 200;
    disconnect = true;
    await expect(service.send(message)).rejects.toThrow();
    expect(requests).toHaveLength(3);

    disconnect = false;
    const html = authenticationEmailHtml(true, '123456');
    await service.sendAuth({ ...message, html });
    const sent = JSON.parse(requests[3].body);
    expect(sent.html).toBe(html);
    expect(sent.attachments).toEqual([
      {
        content: expect.stringMatching(/^iVBORw0KGgo/),
        filename: 'rccg-logo.png',
        content_id: 'rccg-logo',
      },
      {
        content: expect.stringMatching(/^iVBORw0KGgo/),
        filename: 'oasis-logo-white.png',
        content_id: 'oasis-logo',
      },
    ]);
  });
});
