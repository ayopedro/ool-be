import { ConfigService } from '@nestjs/config';
import { createServer, type Server } from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppConfig } from '../config/configuration';
import type { AuthEmailSettingsService } from './auth-email-settings.service';
import { MessageProvider } from './message-provider.enum';
import { MessagingService } from './messaging.service';
import type { NewsletterEmailSettingsService } from './newsletter-email-settings.service';

describe('SMTP transport security', () => {
  let server: Server;
  let port: number;
  const commands: string[] = [];

  beforeAll(async () => {
    server = createServer((socket) => {
      socket.setEncoding('utf8');
      socket.write('220 localhost ESMTP\r\n');
      let buffer = '';
      socket.on('data', (data) => {
        buffer += data;
        const lines = buffer.split('\r\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          commands.push(line);
          if (line.startsWith('EHLO'))
            socket.write('250-localhost\r\n250 AUTH PLAIN LOGIN\r\n');
          else socket.write('500 command not supported\r\n');
        }
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  });

  it('refuses a server without STARTTLS without sending SMTP credentials', async () => {
    const smtp = {
      provider: MessageProvider.Smtp,
      from: 'sender@example.test',
      host: '127.0.0.1',
      port,
      secure: false,
      username: 'smtp-user',
      password: 'smtp-password',
    };
    const service = new MessagingService(
      new ConfigService() as ConfigService<AppConfig, true>,
      { resolve: async () => smtp } as AuthEmailSettingsService,
      { resolve: async () => smtp } as NewsletterEmailSettingsService,
    );
    const message = {
      to: 'recipient@example.test',
      subject: 'Test',
      text: 'Hello',
    };
    await expect(service.send(message)).rejects.toThrow(
      'SMTP email delivery failed',
    );
    await expect(service.sendAuth(message)).rejects.toThrow(
      'SMTP authentication email delivery failed',
    );
    expect(commands.some((command) => command.startsWith('STARTTLS'))).toBe(
      true,
    );
    expect(commands.some((command) => command.startsWith('AUTH'))).toBe(false);
    expect(commands.join(' ')).not.toContain('smtp-password');
  });
});
