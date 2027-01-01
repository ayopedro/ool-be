import { setTimeout as sleep } from 'node:timers/promises';
import { Prisma } from '../generated/prisma/client';

/** How many times a serializable transaction is tried before its conflict is passed on. */
export const CONFLICT_ATTEMPTS = 3;

/**
 * Runs a serializable transaction again when PostgreSQL cancels it because a concurrent one
 * touched the same rows (Prisma's P2034: "write conflict or deadlock, please retry"). Only for
 * transactions that do nothing outside the database, since the whole callback runs again.
 */
export async function retryOnConflict<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      const conflict =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2034';
      if (!conflict || attempt >= CONFLICT_ATTEMPTS) throw error;
      // A short, jittered pause so the two transactions don't collide again.
      await sleep(attempt * (10 + Math.random() * 40));
    }
  }
}
