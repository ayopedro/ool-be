import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { normaliseEmail, type SuppressionUpdate } from './ses-notification';

const PAGE_SIZE = 50;

/**
 * Addresses mail must not go to. A hard bounce stops everything. A complaint stops everything
 * except sign-in codes and password resets ("auth"), which the person asked for themselves.
 */
@Injectable()
export class EmailSuppressionService {
  constructor(private readonly prisma: PrismaService) {}

  async blocks(email: string, kind: 'general' | 'auth') {
    const found = await this.prisma.emailSuppression.findUnique({
      where: { email: normaliseEmail(email) },
      select: { reason: true },
    });
    if (!found) return false;
    return kind === 'general' || found.reason === 'BOUNCE';
  }

  /** Adds or updates addresses. A bounce outranks a complaint, so it is never downgraded. */
  async record({ emails, reason, detail }: SuppressionUpdate) {
    for (const email of new Set(emails)) {
      const existing = await this.prisma.emailSuppression.findUnique({
        where: { email },
        select: { reason: true },
      });
      if (existing?.reason === 'BOUNCE' && reason === 'COMPLAINT') continue;
      await this.prisma.emailSuppression.upsert({
        where: { email },
        create: { email, reason, detail },
        update: { reason, detail },
      });
    }
  }

  async list(page = 1, search?: string) {
    const where = search
      ? { email: { contains: search.trim().toLowerCase() } }
      : {};
    const [data, total] = await this.prisma.$transaction([
      this.prisma.emailSuppression.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.prisma.emailSuppression.count({ where }),
    ]);
    return {
      data,
      total,
      page,
      pageSize: PAGE_SIZE,
      totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    };
  }

  /** Lets mail go to an address again, such as after someone fixed their mailbox. */
  async remove(email: string) {
    const deleted = await this.prisma.emailSuppression.deleteMany({
      where: { email: normaliseEmail(email) },
    });
    if (!deleted.count)
      throw new NotFoundException('That address isn’t blocked');
    return { email: normaliseEmail(email) };
  }
}
