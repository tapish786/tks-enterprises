import 'dotenv/config';
import { disconnectPrisma, getPrismaClient } from '../database/prisma.js';
import { formatOutboxStatusSummary, getOutboxStatusSummary } from '../modules/email/outbox-status.js';

try {
  const summary = await getOutboxStatusSummary(getPrismaClient());
  console.log(formatOutboxStatusSummary(summary));
} catch {
  console.error('Unable to read EmailOutbox status. Check backend database configuration and connectivity.');
  process.exitCode = 1;
} finally {
  try {
    await disconnectPrisma();
  } catch {
    console.error('Database client shutdown failed.');
    process.exitCode = 1;
  }
}
