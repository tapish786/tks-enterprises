import type { PrismaClient } from '../../generated/prisma/client.js';
import { logSafeDiagnostic } from '../../diagnostics.js';
import { decryptOutboxMessage } from './email.crypto.js';
import { OUTBOX_STALE_LOCK_MS } from './outbox.constants.js';
import { SmtpDeliveryError, SmtpService, smtpIsConfigured, type OutboundEmail } from './smtp.service.js';

const MAX_ATTEMPTS = 8;
const POLL_CONNECTION_CODES = new Set([
  'P1000', 'P1001', 'P1002', 'P1008', 'P1017', 'P2024',
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', 'ENOTFOUND', 'EAI_AGAIN',
]);
const POLL_SCHEMA_CODES = new Set(['P2021', 'P2022']);

export function categorizeOutboxPollError(error: unknown):
  | 'OUTBOX_POLL_CONNECTION_FAILED'
  | 'OUTBOX_POLL_QUERY_FAILED'
  | 'OUTBOX_POLL_UNKNOWN_FAILED' {
  const code = typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code.toUpperCase()
    : '';
  if (POLL_CONNECTION_CODES.has(code)) return 'OUTBOX_POLL_CONNECTION_FAILED';
  if (POLL_SCHEMA_CODES.has(code) || /^P\d{4}$/.test(code)) return 'OUTBOX_POLL_QUERY_FAILED';
  return 'OUTBOX_POLL_UNKNOWN_FAILED';
}

interface OutboxRecord {
  id: string;
  encryptedData: string;
  recipient: string;
  attempts: number;
  lockedAt: Date;
}

export class EmailOutboxWorker {
  private running = false;

  constructor(
    private readonly getClient: () => PrismaClient,
    private readonly smtp = new SmtpService(),
  ) {}

  async processBatch(now?: Date, limit = 10): Promise<void> {
    if (this.running || !smtpIsConfigured()) return;
    this.running = true;
    try {
      for (let index = 0; index < limit; index += 1) {
        // Use a fresh lease timestamp for each row in production; a fixed
        // timestamp remains injectable for deterministic tests.
        const record = await this.claimOne(now ?? new Date());
        if (!record) break;
        await this.deliver(record, now);
      }
    } finally {
      this.running = false;
    }
  }

  private async claimOne(now: Date): Promise<OutboxRecord | null> {
    const staleBefore = new Date(now.getTime() - OUTBOX_STALE_LOCK_MS);
    const prisma = this.getClient();
    const candidate = await prisma.emailOutbox.findFirst({
      where: {
        OR: [
          { status: 'PENDING', availableAt: { lte: now } },
          { status: 'PROCESSING', lockedAt: { lte: staleBefore } },
        ],
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true, encryptedData: true, recipient: true, attempts: true, status: true, availableAt: true, lockedAt: true },
    });
    if (!candidate) return null;
    const claimed = await prisma.emailOutbox.updateMany({
      where: {
        id: candidate.id,
        OR: [
          { status: 'PENDING', availableAt: { lte: now } },
          { status: 'PROCESSING', lockedAt: { lte: staleBefore } },
        ],
      },
      data: { status: 'PROCESSING', lockedAt: now },
    });
    return claimed.count === 1 ? { ...candidate, lockedAt: now } : null;
  }

  private async deliver(record: OutboxRecord, now?: Date): Promise<void> {
    let email: OutboundEmail;
    try {
      email = decryptOutboxMessage<OutboundEmail>(record.encryptedData);
    } catch {
      await this.scheduleRetry(record, now, 'OUTBOX_DECRYPTION_FAILED');
      return;
    }

    if (
      !email
      || typeof email.to !== 'string'
      || email.to !== record.recipient
      || typeof email.subject !== 'string'
      || typeof email.text !== 'string'
    ) {
      await this.scheduleRetry(record, now, 'OUTBOX_VALIDATION_FAILED');
      return;
    }

    try {
      await this.smtp.send({ ...email, messageId: `<${record.id}@tks-enterprises.invalid>` });
    } catch (error) {
      const category = error instanceof SmtpDeliveryError ? error.category : 'SMTP_UNKNOWN_FAILED';
      await this.scheduleRetry(record, now, category);
      return;
    }

    try {
      await this.getClient().emailOutbox.updateMany({
        where: { id: record.id, status: 'PROCESSING', lockedAt: record.lockedAt },
        data: { status: 'SENT', sentAt: new Date(), lockedAt: null, lastErrorCode: null },
      });
    } catch {
      // Keep the row PROCESSING until its lease expires; SMTP may already have accepted it.
      logSafeDiagnostic('Email outbox status update failed', 'OUTBOX_STATUS_UPDATE_FAILED', { correlationId: record.id });
    }
  }

  private async scheduleRetry(
    record: OutboxRecord,
    now: Date | undefined,
    category: 'OUTBOX_DECRYPTION_FAILED' | 'OUTBOX_VALIDATION_FAILED' | 'SMTP_AUTH_FAILED' | 'SMTP_CONNECTION_FAILED' | 'SMTP_TLS_FAILED' | 'SMTP_PROVIDER_REJECTED' | 'SMTP_UNKNOWN_FAILED',
  ): Promise<void> {
    const attempts = record.attempts + 1;
    const delay = Math.min(60 * 60_000, 30_000 * 2 ** Math.min(attempts - 1, 7));
    const retryBase = now ?? new Date();
    let retry: { count: number };
    try {
      retry = await this.getClient().emailOutbox.updateMany({
        where: { id: record.id, status: 'PROCESSING', lockedAt: record.lockedAt },
        data: {
          attempts,
          status: attempts >= MAX_ATTEMPTS ? 'FAILED' : 'PENDING',
          availableAt: new Date(retryBase.getTime() + delay),
          lockedAt: null,
          lastErrorCode: 'DELIVERY_FAILED',
        },
      });
    } catch (error) {
      logSafeDiagnostic('Email outbox status update failed', 'OUTBOX_STATUS_UPDATE_FAILED', { correlationId: record.id });
      throw error;
    }
    if (retry.count === 1) logSafeDiagnostic('Email outbox delivery failed', category, { correlationId: record.id });
  }
}

export function startEmailOutboxWorker(getClient: () => PrismaClient): () => void {
  const worker = new EmailOutboxWorker(getClient);
  const poll = () => {
    void worker.processBatch().catch((error: unknown) => {
      logSafeDiagnostic('Email outbox poll failed', categorizeOutboxPollError(error));
    });
  };
  const timer = setInterval(poll, 5_000);
  timer.unref();
  poll();
  return () => clearInterval(timer);
}
