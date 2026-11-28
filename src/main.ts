import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import type { AppConfig } from './config/configuration';
import { setupSwagger } from './swagger';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableCors();
  app.enableShutdownHooks();
  setupSwagger(app);
  const appConfig = app.get<ConfigService<AppConfig, true>>(ConfigService);
  await app.listen(appConfig.get('app.port', { infer: true }));
}
void bootstrap();
