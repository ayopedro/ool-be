import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { json, text } from 'express';
import helmet from 'helmet';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';
import type { AppConfig } from './config/configuration';
import { corsAllows } from './config/validation/cors';
import { setupSwagger } from './swagger';
import { responseLogger } from './logging/response-logger';
import { OtelLogger } from './telemetry/otel-logger';
import { startTelemetry, telemetryMiddleware } from './telemetry/telemetry';

async function bootstrap() {
  Logger.log(
    startTelemetry() ? 'Telemetry enabled' : 'Telemetry disabled',
    'Telemetry',
  );
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });
  app.useLogger(new OtelLogger());
  const appConfig = app.get<ConfigService<AppConfig, true>>(ConfigService);
  const cors = appConfig.get('cors', { infer: true });
  if (!cors.origins.length && !cors.allowLocalhost)
    Logger.warn(
      'No FRONTEND_URL or CORS_ORIGINS: browsers on other websites cannot call the API',
      'Cors',
    );
  app.enableCors({
    origin: (
      origin: string | undefined,
      done: (error: Error | null, allow?: boolean) => void,
    ) => done(null, corsAllows(cors, origin)),
  });
  // Behind Railway's proxy every request comes from the proxy, so without this, rate limits
  // would lump all visitors together. The address the proxy adds is used, not any the visitor
  // put in front of it.
  app.set('trust proxy', appConfig.get('app.trustProxyHops', { infer: true }));
  const local = appConfig.get('app.environment', { infer: true }) === 'local';
  app.use(
    helmet({
      // Other sites show images this API serves.
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      // Local API docs are served over http.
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
  app.use(responseLogger);
  app.enableShutdownHooks();
  setupSwagger(app);
  await app.listen(appConfig.get('app.port', { infer: true }));
}
void bootstrap();
