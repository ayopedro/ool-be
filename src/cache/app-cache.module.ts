import { Cache, CacheModule } from '@nestjs/cache-manager';
import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createKeyv } from '@keyv/redis';
import type { AppConfig } from '../config/configuration';
import { CacheService } from './cache.service';

@Global()
@Module({
  imports: [
    CacheModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig, true>) => {
        const logger = new Logger(CacheService.name);
        const store = createKeyv(
          {
            url: config.get('redis.url', { infer: true }),
            socket: { reconnectStrategy: false, connectTimeout: 5000 },
          },
          { throwOnConnectError: true, throwOnErrors: true },
        );
        store.on('error', (error) => logger.error(error));
        return { stores: [store] };
      },
    }),
  ],
  providers: [
    {
      provide: CacheService,
      inject: [Cache],
      useFactory: (cache: Cache) => new CacheService(cache),
    },
  ],
  exports: [CacheService],
})
export class AppCacheModule {}
