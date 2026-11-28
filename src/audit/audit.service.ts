import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';

export type AuditAction =
  'login' | 'logout' | 'password_change' | 'password_reset';

@Injectable()
export class AuditService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: Logger,
  ) {}

  async record(action: AuditAction, userId: string): Promise<void> {
    try {
      await this.prisma.auditEvent.create({ data: { action, userId } });
    } catch {
      this.logger.error(
        `Failed to write audit event: ${action}`,
        AuditService.name,
      );
    }
  }

  async list(limit: number, offset: number) {
    if (
      limit < 1 ||
      limit > 100 ||
      !Number.isSafeInteger(limit) ||
      offset < 0 ||
      offset > 2147483647 ||
      !Number.isSafeInteger(offset)
    ) {
      throw new BadRequestException('Invalid audit pagination');
    }
    return this.prisma.auditEvent.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
      skip: offset,
    });
  }
}
