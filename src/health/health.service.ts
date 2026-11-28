import { randomUUID } from 'node:crypto';
import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CacheService } from '../cache/cache.service';
import { PrismaService } from '../database/prisma.service';

type DependencyStatus = 'up' | 'down';

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  async checkReadiness() {
    const [database, redis] = await Promise.all([
      this.checkDependency('database', () => this.prisma.$queryRaw`SELECT 1`),
      this.checkDependency('redis', () =>
        this.cache.get<unknown>(`health:ready:${randomUUID()}`),
      ),
    ]);
    const checks = { database, redis };
    const failed = Object.entries(checks).filter(
      ([, status]) => status === 'down',
    );

    if (failed.length > 0) {
      throw new ServiceUnavailableException({
        message: 'Readiness check failed',
        errors: Object.fromEntries(
          failed.map(([dependency]) => [dependency, ['unavailable']]),
        ),
      });
    }

    return { status: 'ok', checks };
  }

  private async checkDependency(
    name: string,
    check: () => Promise<unknown>,
  ): Promise<DependencyStatus> {
    try {
      await check();
      return 'up';
    } catch {
      this.logger.error(`Readiness check failed for ${name}`);
      return 'down';
    }
  }
}
