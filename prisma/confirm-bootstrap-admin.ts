import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { isEmail } from 'class-validator';
import { PrismaClient } from '../src/generated/prisma/client';
import { env } from '../src/config/env';
import { confirmExistingBootstrapAdmin } from './super-admin';

async function main() {
  const email = env.require('BOOTSTRAP_ADMIN_EMAIL').trim().toLowerCase();
  const confirmation = env.require('CONFIRM_ORIGINAL_BOOTSTRAP_ADMIN');
  if (!isEmail(email) || confirmation !== email) {
    throw new Error(
      'Set CONFIRM_ORIGINAL_BOOTSTRAP_ADMIN to the verified original bootstrap email',
    );
  }
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.require('DATABASE_URL') }),
  });
  try {
    await confirmExistingBootstrapAdmin(prisma, email);
    console.log('Original bootstrap admin confirmed.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error('Bootstrap admin confirmation failed', error);
  process.exitCode = 1;
});
