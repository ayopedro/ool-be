import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { json } from 'express';
import { AppModule } from './app.module';
import type { AppConfig } from './config/configuration';
import { setupSwagger } from './swagger';
import { startTelemetry, telemetryMiddleware } from './telemetry/telemetry';

async function bootstrap() {
  startTelemetry();
  const app = await NestFactory.create(AppModule);
  app.enableCors();
  app.use('/telemetry/browser', json({ limit: '16kb' }));
  app.use(telemetryMiddleware);
  app.enableShutdownHooks();
  setupSwagger(app);
  const appConfig = app.get<ConfigService<AppConfig, true>>(ConfigService);
  await app.listen(appConfig.get('app.port', { infer: true }));
}
void bootstrap();
