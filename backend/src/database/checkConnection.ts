import { disconnectPrisma, verifyDatabaseConnection } from './prisma.js';

try {
  await verifyDatabaseConnection();
  console.log('Neon PostgreSQL connection check succeeded.');
} catch (error: unknown) {
  console.error(error instanceof Error ? error.message : 'Database connection check failed.');
  process.exitCode = 1;
} finally {
  try {
    await disconnectPrisma();
  } catch {
    console.error('Failed to close the Prisma database client cleanly.');
    process.exitCode = 1;
  }
}
