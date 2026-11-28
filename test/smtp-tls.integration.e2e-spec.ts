import { ConfigService } from '@nestjs/config';
import { readFileSync } from 'node:fs';
import { createServer as createTcpServer, type Socket } from 'node:net';
import {
  createSecureContext,
  createServer as createTlsServer,
  TLSSocket,
} from 'node:tls';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppConfig } from '../src/config/configuration';
import type { AuthEmailSettingsService } from '../src/messaging/auth-email-settings.service';
import { MessageProvider } from '../src/messaging/message-provider.enum';
import { MessagingService } from '../src/messaging/messaging.service';
import type { NewsletterEmailSettingsService } from '../src/messaging/newsletter-email-settings.service';

const certPath = process.env.SMTP_FIXTURE_CERT;
const keyPath = process.env.SMTP_FIXTURE_KEY;

describe.skipIf(!certPath || !keyPath || !process.env.NODE_EXTRA_CA_CERTS)(
  'SMTP TLS fixture',
  () => {
    const messages: string[] = [];
    let tlsPort: number;
    let startTlsPort: number;
    let implicit: ReturnType<typeof createTlsServer>;
    let startTls: ReturnType<typeof createTcpServer>;

    beforeAll(async () => {
      const cert = readFileSync(certPath!);
      const key = readFileSync(keyPath!);
      const secureContext = createSecureContext({ cert, key });
      const handle = (socket: Socket, encrypted: boolean) => {
        let buffer = '';
        let body = '';
        let inData = false;
        const onData = (chunk: Buffer) => {
          buffer += chunk.toString();
          const lines = buffer.split('\r\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            if (inData) {
              if (line === '.') {
                messages.push(body);
                inData = false;
                socket.write('250 queued\r\n');
              } else body += `${line}\n`;
            } else if (line.startsWith('EHLO')) {
              socket.write(
                `250-localhost\r\n${encrypted ? '' : '250-STARTTLS\r\n'}250 AUTH PLAIN\r\n`,
              );
            } else if (line === 'STARTTLS' && !encrypted) {
              socket.removeListener('data', onData);
              socket.write('220 Begin TLS\r\n');
              const upgraded = new TLSSocket(socket, {
                isServer: true,
                secureContext,
              });
              handle(upgraded, true);
              return;
            } else if (line.startsWith('AUTH PLAIN'))
              socket.write('235 authenticated\r\n');
            else if (
              line.startsWith('MAIL FROM:') ||
              line.startsWith('RCPT TO:')
            )
              socket.write('250 accepted\r\n');
            else if (line === 'DATA') {
              inData = true;
              socket.write('354 send data\r\n');
            } else if (line === 'QUIT') socket.end('221 bye\r\n');
            else socket.write('500 unsupported\r\n');
          }
        };
        socket.on('data', onData);
      };
      implicit = createTlsServer({ cert, key }, (socket) => {
        socket.write('220 localhost ESMTP\r\n');
        handle(socket, true);
      });
      startTls = createTcpServer((socket) => {
        socket.write('220 localhost ESMTP\r\n');
        handle(socket, false);
      });
      await Promise.all([
        new Promise<void>((resolve) =>
          implicit.listen(0, '127.0.0.1', resolve),
        ),
        new Promise<void>((resolve) =>
          startTls.listen(0, '127.0.0.1', resolve),
        ),
      ]);
      tlsPort = (implicit.address() as AddressInfo).port;
      startTlsPort = (startTls.address() as AddressInfo).port;
    });

    afterAll(async () => {
      await Promise.all(
        [implicit, startTls].map(
          (server) =>
            new Promise<void>((resolve, reject) =>
              server.close((error) => (error ? reject(error) : resolve())),
            ),
        ),
      );
    });

    it('sends through implicit TLS and STARTTLS for the separate email settings', async () => {
      const base = {
        provider: MessageProvider.Smtp,
        from: 'sender@example.test',
        host: '127.0.0.1',
        username: 'test-user',
        password: 'test-password',
      };
      const service = new MessagingService(
        new ConfigService() as ConfigService<AppConfig, true>,
        {
          resolve: async () => ({ ...base, port: tlsPort, secure: true }),
        } as AuthEmailSettingsService,
        {
          resolve: async () => ({ ...base, port: startTlsPort, secure: false }),
        } as NewsletterEmailSettingsService,
      );
      const message = {
        to: 'recipient@example.test',
        subject: 'Test',
        text: 'TLS message',
      };
      await service.sendAuth(message);
      await service.send(message);
      expect(messages).toHaveLength(2);
      expect(messages.every((body) => body.includes('TLS message'))).toBe(true);
    });
  },
);
