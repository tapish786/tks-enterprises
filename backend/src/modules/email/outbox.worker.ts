import type { PrismaClient } from '../../generated/prisma/client.js';
import { logSafeDiagnostic } from '../../diagnostics.js';
import { decryptOutboxMessage } from './email.crypto.js';
import { OUTBOX_STALE_LOCK_MS } from './outbox.constants.js';
import { BREVO_IDEMPOTENCY_TTL_MS, BrevoDeliveryError, BrevoService, brevoIsConfigured, type OutboundEmail } from './brevo.service.js';

const MAX_ATTEMPTS = 8;
const POLL_CONNECTION_CODES = new Set([
  'P1000', 'P1001', 'P1002', 'P1008', 'P1017', 'P2024',
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', 'ENOTFOUND', 'EAI_AGAIN',
]);
const POLL_SCHEMA_CODES = new Set(['P2021', 'P2022']);

interface EmailDelivery {
  send(email: OutboundEmail): Promise<void>;
}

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
  claimedFromProcessing: boolean;
  previousLockedAt: Date | null;
  createdAt: Date;
  lastErrorCode: string | null;
}

const AMBIGUOUS_DELIVERY_CATEGORIES = new Set([
  'BREVO_CONNECTION_FAILED', 'BREVO_PROVIDER_FAILED', 'BREVO_UNKNOWN_FAILED',
]);

export class EmailOutboxWorker {
  private running = false;
  private configurationWarningLogged = false;

  constructor(
    private readonly getClient: () => PrismaClient,
    private readonly emailDelivery: EmailDelivery = new BrevoService(),
  ) {}

  async processBatch(now?: Date, limit = 10): Promise<void> {
    if (this.running) return;
    if (!brevoIsConfigured()) {
      if (!this.configurationWarningLogged) {
        logSafeDiagnostic('Email outbox worker is not configured', 'BREVO_CONFIGURATION_FAILED');
        this.configurationWarningLogged = true;
      }
      return;
    }
    this.configurationWarningLogged = false;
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
      select: {
        id: true, encryptedData: true, recipient: true, attempts: true, status: true,
        availableAt: true, lockedAt: true, createdAt: true, lastErrorCode: true,
      },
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
    if (claimed.count !== 1) return null;
    logSafeDiagnostic('Email outbox record claimed', 'OUTBOX_RECORD_CLAIMED', { correlationId: candidate.id });
    return {
      ...candidate,
      lockedAt: now,
      claimedFromProcessing: candidate.status === 'PROCESSING',
      previousLockedAt: candidate.lockedAt,
    };
  }

  private async deliver(record: OutboxRecord, now?: Date): Promise<void> {
    const currentTime = now ?? new Date();
    const ambiguousPreviousAttempt = record.claimedFromProcessing
      || (record.lastErrorCode !== null && AMBIGUOUS_DELIVERY_CATEGORIES.has(record.lastErrorCode));
    const lastPossibleAttemptAt = record.claimedFromProcessing
      ? record.previousLockedAt
      : record.createdAt;
    if (
      ambiguousPreviousAttempt
      && lastPossibleAttemptAt !== null
      && currentTime.getTime() - lastPossibleAttemptAt.getTime() >= BREVO_IDEMPOTENCY_TTL_MS
    ) {
      await this.markOutcomeUnknown(record);
      return;
    }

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
      await this.emailDelivery.send({ ...email, idempotencyKey: record.id });
    } catch (error) {
      const category = error instanceof BrevoDeliveryError ? error.category : 'BREVO_UNKNOWN_FAILED';
      await this.scheduleRetry(record, now, category);
      return;
    }

    try {
      const updated = await this.getClient().emailOutbox.updateMany({
        where: { id: record.id, status: 'PROCESSING', lockedAt: record.lockedAt },
        data: { status: 'SENT', sentAt: new Date(), lockedAt: null, lastErrorCode: null },
      });
      if (updated.count !== 1) {
        logSafeDiagnostic('Email outbox accepted status update did not match its lease', 'OUTBOX_STATUS_UPDATE_FAILED', { correlationId: record.id });
        return;
      }
      logSafeDiagnostic('Brevo accepted email; outbox marked sent', 'OUTBOX_PROVIDER_ACCEPTED', { correlationId: record.id });
    } catch {
      // Keep the row PROCESSING until its lease expires; Brevo may already have accepted it.
      logSafeDiagnostic('Email outbox status update failed', 'OUTBOX_STATUS_UPDATE_FAILED', { correlationId: record.id });
    }
  }

  private async scheduleRetry(
    record: OutboxRecord,
    now: Date | undefined,
    category: 'OUTBOX_DECRYPTION_FAILED' | 'OUTBOX_VALIDATION_FAILED' | 'BREVO_AUTH_FAILED' | 'BREVO_AUTHORIZATION_FAILED' | 'BREVO_CONFIGURATION_FAILED' | 'BREVO_CONNECTION_FAILED' | 'BREVO_RATE_LIMITED' | 'BREVO_PROVIDER_FAILED' | 'BREVO_PROVIDER_REJECTED' | 'BREVO_UNKNOWN_FAILED',
  ): Promise<void> {
    const retryBase = now ?? new Date();
    if (
      AMBIGUOUS_DELIVERY_CATEGORIES.has(category)
      && retryBase.getTime() - record.createdAt.getTime() >= BREVO_IDEMPOTENCY_TTL_MS
    ) {
      await this.markOutcomeUnknown(record);
      return;
    }

    const attempts = record.attempts + 1;
    const delay = Math.min(60 * 60_000, 30_000 * 2 ** Math.min(attempts - 1, 7));
    let retry: { count: number };
    try {
      retry = await this.getClient().emailOutbox.updateMany({
        where: { id: record.id, status: 'PROCESSING', lockedAt: record.lockedAt },
        data: {
          attempts,
          status: attempts >= MAX_ATTEMPTS ? 'FAILED' : 'PENDING',
          availableAt: new Date(retryBase.getTime() + delay),
          lockedAt: null,
          lastErrorCode: category,
        },
      });
    } catch (error) {
      logSafeDiagnostic('Email outbox status update failed', 'OUTBOX_STATUS_UPDATE_FAILED', { correlationId: record.id });
      throw error;
    }
    if (retry.count === 1) logSafeDiagnostic('Email outbox delivery failed', category, { correlationId: record.id });
  }

  private async markOutcomeUnknown(record: OutboxRecord): Promise<void> {
    try {
      const result = await this.getClient().emailOutbox.updateMany({
        where: { id: record.id, status: 'PROCESSING', lockedAt: record.lockedAt },
        data: {
          status: 'FAILED',
          lockedAt: null,
          lastErrorCode: 'DELIVERY_OUTCOME_UNKNOWN',
        },
      });
      if (result.count !== 1) return;
    } catch {
      logSafeDiagnostic('Email outbox status update failed', 'OUTBOX_STATUS_UPDATE_FAILED', { correlationId: record.id });
      throw new Error('Unable to persist the unknown email delivery outcome.');
    }
    logSafeDiagnostic('Email outbox delivery outcome unknown', 'BREVO_DELIVERY_OUTCOME_UNKNOWN', { correlationId: record.id });
  }
}

export function startEmailOutboxWorker(
  getClient: () => PrismaClient,
  emailDelivery: EmailDelivery = new BrevoService(),
  intervalMs = 5_000,
): () => Promise<void> {
  const worker = new EmailOutboxWorker(getClient, emailDelivery);
  let stopped = false;
  let inFlightPoll: Promise<void> | null = null;
  let stopPromise: Promise<void> | null = null;
  const poll = () => {
    if (stopped || inFlightPoll) return;
    inFlightPoll = worker.processBatch()
      .catch((error: unknown) => {
        logSafeDiagnostic('Email outbox poll failed', categorizeOutboxPollError(error));
      })
      .finally(() => { inFlightPoll = null; });
  };
  const timer = setInterval(poll, intervalMs);
  timer.unref();
  logSafeDiagnostic('Email outbox worker started', 'OUTBOX_WORKER_STARTED');
  poll();
  return () => {
    if (stopPromise) return stopPromise;
    stopped = true;
    clearInterval(timer);
    stopPromise = (async () => {
      await inFlightPoll;
      logSafeDiagnostic('Email outbox worker stopped', 'OUTBOX_WORKER_STOPPED');
    })();
    return stopPromise;
  };
}
