import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { env } from '../src/config/env';
import { seedHymns } from './hymn-seed';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: env.require('DATABASE_URL') }),
});

seedHymns(prisma)
  .then((count) => console.log(`Loaded ${count} hymns`))
  .catch((error: unknown) => {
    console.error('Failed to load the hymns', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
