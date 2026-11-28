import type { Prisma } from '../generated/prisma/client';

export async function lockNewsletterSettings(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(1869573228, 1)`;
}
