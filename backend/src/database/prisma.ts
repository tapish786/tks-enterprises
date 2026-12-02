import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

type PrismaGlobal = typeof globalThis & {
  prismaClient?: PrismaClient;
};

const prismaGlobal = globalThis as PrismaGlobal;
let prismaClient = prismaGlobal.prismaClient;

/** Returns the process-wide Prisma Client, creating it only on first use. */
export function getPrismaClient(): PrismaClient {
  if (prismaClient !== undefined) return prismaClient;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is not configured. Set it to Neon’s pooled connection string.');
  }

  prismaClient = new PrismaClient({
    // Bound connection acquisition and individual driver queries so a lost
    // Neon connection cannot leave an API handler waiting indefinitely.
    adapter: new PrismaPg({
      connectionString,
      connectionTimeoutMillis: 10_000,
      query_timeout: 30_000,
    }),
  });

  if (process.env.NODE_ENV !== 'production') {
    prismaGlobal.prismaClient = prismaClient;
  }

  return prismaClient;
}

/** Disconnects the shared client if it has been created. */
export async function disconnectPrisma(): Promise<void> {
  if (prismaClient === undefined) return;

  const client = prismaClient;
  prismaClient = undefined;

  if (prismaGlobal.prismaClient === client) {
    delete prismaGlobal.prismaClient;
  }

  await client.$disconnect();
}

/** Checks connectivity with a read-only query and replaces driver errors. */
export async function verifyDatabaseConnection(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not configured. Set it to Neon’s pooled connection string.');
  }

  try {
    await getPrismaClient().$queryRaw`SELECT 1`;
  } catch {
    throw new Error('Neon PostgreSQL connection check failed. Verify DATABASE_URL and database availability.');
  }
}
