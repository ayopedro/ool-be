import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { json, text } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';
import type { AppConfig } from './config/configuration';
import { setupSwagger } from './swagger';
import { startTelemetry, telemetryMiddleware } from './telemetry/telemetry';

async function bootstrap() {
  Logger.log(
    startTelemetry() ? 'Telemetry enabled' : 'Telemetry disabled',
    'Telemetry',
  );
  const app = await NestFactory.create(AppModule);
  app.enableCors();
  // Wrapped so Nest doesn't see a layer named `jsonParser` and skip its global JSON parser.
  const telemetryJson = json({ limit: '16kb' });
  app.use(
    '/telemetry/browser',
    (req: Request, res: Response, next: NextFunction) =>
      telemetryJson(req, res, next),
  );
  // Amazon SNS posts its JSON as text/plain, which the JSON parser would leave unread.
  const snsText = text({ type: () => true, limit: '256kb' });
  app.use('/webhooks/ses', (req: Request, res: Response, next: NextFunction) =>
    snsText(req, res, next),
  );
  app.use(telemetryMiddleware);
  app.enableShutdownHooks();
  setupSwagger(app);
  const appConfig = app.get<ConfigService<AppConfig, true>>(ConfigService);
  await app.listen(appConfig.get('app.port', { infer: true }));
}
void bootstrap();
