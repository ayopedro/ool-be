import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { json, text } from 'express';
import helmet from 'helmet';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';
import type { AppConfig } from './config/configuration';
import { corsAllows } from './config/validation/cors';
import { setupSwagger } from './swagger';
import { startTelemetry, telemetryMiddleware } from './telemetry/telemetry';

async function bootstrap() {
  Logger.log(
    startTelemetry() ? 'Telemetry enabled' : 'Telemetry disabled',
    'Telemetry',
  );
  const app = await NestFactory.create(AppModule);
  const appConfig = app.get<ConfigService<AppConfig, true>>(ConfigService);
  const cors = appConfig.get('cors', { infer: true });
  if (!cors.origins.length && !cors.allowLocalhost)
    Logger.warn(
      'No FRONTEND_URL or CORS_ORIGINS: browsers on other websites cannot call the API',
      'Cors',
    );
  // Only our own websites may call the API from a browser. The app sends no Origin.
  app.enableCors({
    origin: (
      origin: string | undefined,
      done: (error: Error | null, allow?: boolean) => void,
    ) => done(null, corsAllows(cors, origin)),
  });
  const local = appConfig.get('app.environment', { infer: true }) === 'local';
  app.use(
    helmet({
      // The website and emails show images this API serves.
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      // Locally the API docs are served over http.
      contentSecurityPolicy: local
        ? { directives: { upgradeInsecureRequests: null } }
        : true,
    }),
  );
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
  await app.listen(appConfig.get('app.port', { infer: true }));
}
void bootstrap();
