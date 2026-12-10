import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { decryptOutboxMessage, encryptOutboxMessage } from '../src/modules/email/email.crypto.js';
import { categorizeOutboxPollError, EmailOutboxWorker, startEmailOutboxWorker } from '../src/modules/email/outbox.worker.js';
import { BrevoDeliveryError, BrevoService, brevoIsConfigured, categorizeBrevoError, type OutboundEmail } from '../src/modules/email/brevo.service.js';

const environmentKeys = [
  'OUTBOX_ENCRYPTION_KEY',
  'BREVO_API_KEY',
  'BREVO_SENDER_EMAIL',
  'BREVO_SENDER_NAME',
] as const;
const savedEnvironment = Object.fromEntries(environmentKeys.map((key) => [key, process.env[key]]));

function configureTestEmailEnvironment() {
  process.env.OUTBOX_ENCRYPTION_KEY = Buffer.alloc(32, 17).toString('base64');
  process.env.BREVO_API_KEY = 'test-api-key';
  process.env.BREVO_SENDER_EMAIL = 'notifications@example.test';
  process.env.BREVO_SENDER_NAME = 'TKS Tests';
}

before(configureTestEmailEnvironment);
after(() => {
  for (const key of environmentKeys) {
    const value = savedEnvironment[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe('encrypted email outbox', () => {
  it('categorizes outbox poll failures without exposing exception details', () => {
    assert.equal(categorizeOutboxPollError({ code: 'P1001', message: 'PRIVATE_DATABASE_HOST' }), 'OUTBOX_POLL_CONNECTION_FAILED');
    assert.equal(categorizeOutboxPollError({ code: 'P2021', message: 'PRIVATE_SCHEMA_DETAILS' }), 'OUTBOX_POLL_QUERY_FAILED');
    assert.equal(categorizeOutboxPollError(new Error('PRIVATE_DATABASE_ERROR')), 'OUTBOX_POLL_UNKNOWN_FAILED');
  });

  it('encrypts and authenticates outbox messages', () => {
    const value = { to: 'team@example.test', subject: 'Test', text: 'Private body' };
    const encrypted = encryptOutboxMessage(value);
    assert.deepEqual(decryptOutboxMessage(encrypted), value);

    const parts = encrypted.split('.');
    const first = parts[2]?.[0];
    assert.ok(first);
    parts[2] = `${first === 'A' ? 'B' : 'A'}${parts[2]?.slice(1)}`;
    assert.throws(() => decryptOutboxMessage(parts.join('.')));
  });

  it('requires a 32-byte encryption key without disclosing its value', () => {
    const key = process.env.OUTBOX_ENCRYPTION_KEY;
    delete process.env.OUTBOX_ENCRYPTION_KEY;
    try {
      assert.throws(() => encryptOutboxMessage({ text: 'test' }), /OUTBOX_ENCRYPTION_KEY is not configured/);
      process.env.OUTBOX_ENCRYPTION_KEY = Buffer.alloc(8, 1).toString('base64');
      assert.throws(() => encryptOutboxMessage({ text: 'test' }), /must encode 32 bytes/);
    } finally {
      if (key === undefined) delete process.env.OUTBOX_ENCRYPTION_KEY;
      else process.env.OUTBOX_ENCRYPTION_KEY = key;
    }
  });

  it('maps the Brevo sender, recipient, text content and stable idempotency key', async () => {
    const requests: Array<Record<string, unknown>> = [];
    const clientFactory = (apiKey: string) => {
      assert.equal(apiKey, 'test-api-key');
      return { transactionalEmails: { async sendTransacEmail(request: Record<string, unknown>, options: Record<string, unknown>) {
        requests.push({ ...request, options });
        return { messageId: 'mock-message-id' };
      } } };
    };
    const brevo = new BrevoService(clientFactory);
    const email: OutboundEmail = {
      to: 'team@example.test', subject: 'Test', text: 'Mocked only',
      idempotencyKey: '00000000-0000-4000-8000-000000000abc',
    };

    await brevo.send(email);
    assert.deepEqual(requests[0], {
      sender: { email: 'notifications@example.test', name: 'TKS Tests' },
      to: [{ email: 'team@example.test' }],
      subject: 'Test',
      textContent: 'Mocked only',
      headers: { idempotencyKey: email.idempotencyKey },
      options: { maxRetries: 0 },
    });
  });

  it('fails closed when Brevo configuration is incomplete', async () => {
    const oldKey = process.env.BREVO_API_KEY;
    delete process.env.BREVO_API_KEY;
    try {
      const brevo = new BrevoService(() => { throw new Error('client must not be created'); });
      await assert.rejects(
        brevo.send({ to: 'team@example.test', subject: 'Test', text: 'No provider', idempotencyKey: '00000000-0000-4000-8000-000000000001' }),
        (error: unknown) => error instanceof BrevoDeliveryError && error.category === 'BREVO_CONFIGURATION_FAILED',
      );
    } finally {
      if (oldKey === undefined) delete process.env.BREVO_API_KEY;
      else process.env.BREVO_API_KEY = oldKey;
    }
  });

  it('trims Brevo configuration and rejects blank keys, malformed sender addresses, and empty sender names', async () => {
    const keys = ['BREVO_API_KEY', 'BREVO_SENDER_EMAIL', 'BREVO_SENDER_NAME'] as const;
    const saved = keys.map((key) => process.env[key]);
    try {
      process.env.BREVO_API_KEY = ' test-api-key ';
      process.env.BREVO_SENDER_EMAIL = ' notifications@example.test ';
      process.env.BREVO_SENDER_NAME = ' TKS Tests ';
      assert.equal(brevoIsConfigured(), true);
      const requests: Array<Record<string, unknown>> = [];
      const brevo = new BrevoService((apiKey) => {
        assert.equal(apiKey, 'test-api-key');
        return { transactionalEmails: { async sendTransacEmail(request: Record<string, unknown>) {
          requests.push(request);
        } } };
      });
      await brevo.send({
        to: 'team@example.test', subject: 'Test', text: 'Mocked only',
        idempotencyKey: '00000000-0000-4000-8000-000000000abc',
      });
      assert.deepEqual(requests[0]?.sender, { email: 'notifications@example.test', name: 'TKS Tests' });

      process.env.BREVO_API_KEY = '   ';
      assert.equal(brevoIsConfigured(), false);
      process.env.BREVO_API_KEY = 'test-api-key';
      process.env.BREVO_SENDER_EMAIL = 'not-an-email';
      assert.equal(brevoIsConfigured(), false);
      process.env.BREVO_SENDER_EMAIL = 'notifications@example.test';
      process.env.BREVO_SENDER_NAME = '   ';
      assert.equal(brevoIsConfigured(), false);
    } finally {
      keys.forEach((key, index) => {
        const value = saved[index];
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      });
    }
  });

  it('classifies authentication, throttling, provider, connection, and unknown failures safely', () => {
    assert.equal(categorizeBrevoError({ statusCode: 401, message: 'PRIVATE_API_KEY' }), 'BREVO_AUTH_FAILED');
    assert.equal(categorizeBrevoError({ statusCode: 403, message: 'PRIVATE_IP_OR_PERMISSION_DETAILS' }), 'BREVO_AUTHORIZATION_FAILED');
    assert.equal(categorizeBrevoError({ statusCode: 429, message: 'PRIVATE_RESPONSE' }), 'BREVO_RATE_LIMITED');
    assert.equal(categorizeBrevoError({ statusCode: 550 }), 'BREVO_PROVIDER_REJECTED');
    assert.equal(categorizeBrevoError({ statusCode: 503 }), 'BREVO_PROVIDER_FAILED');
    assert.equal(categorizeBrevoError({ cause: { code: 'ECONNRESET' } }), 'BREVO_CONNECTION_FAILED');
    assert.equal(categorizeBrevoError(new Error('PRIVATE_PROVIDER_RESPONSE')), 'BREVO_UNKNOWN_FAILED');
  });

  it('wraps Brevo failures without retaining raw provider responses or credentials', async () => {
    const brevo = new BrevoService(() => ({ transactionalEmails: {
      async sendTransacEmail() { throw Object.assign(new Error('SECRET_PROVIDER_BODY test-api-key'), { statusCode: 401 }); },
    } }));
    await assert.rejects(brevo.send({
      to: 'team@example.test', subject: 'Test', text: 'PRIVATE_OTP',
      idempotencyKey: '00000000-0000-4000-8000-000000000001',
    }), (error: unknown) => {
      assert.ok(error instanceof BrevoDeliveryError);
      assert.equal(error.category, 'BREVO_AUTH_FAILED');
      assert.equal(error.message, 'Brevo delivery failed');
      assert.equal(error.message.includes('SECRET_PROVIDER_BODY'), false);
      assert.equal(error.message.includes('test-api-key'), false);
      return true;
    });
  });
});

interface FakeOutboxRow {
  id: string;
  status: string;
  encryptedData: string;
  recipient: string;
  attempts: number;
  availableAt: Date;
  lockedAt: Date | null;
  sentAt: Date | null;
  lastErrorCode: string | null;
  createdAt: Date;
}

function createOutboxHarness(options: {
  attempts?: number;
  failSend?: boolean;
  failSentUpdate?: boolean;
  failRetryUpdate?: boolean;
  encryptedData?: string;
  createdAt?: Date;
  lastErrorCode?: string | null;
} = {}) {
  const now = new Date('2026-11-29T12:00:00.000Z');
  const row: FakeOutboxRow = {
    id: '00000000-0000-4000-8000-000000000abc',
    status: 'PENDING',
    encryptedData: options.encryptedData ?? encryptOutboxMessage({ to: 'team@example.test', subject: 'Test enquiry', text: 'Private body' }),
    recipient: 'team@example.test',
    attempts: options.attempts ?? 0,
    availableAt: new Date(now.getTime() - 1_000),
    lockedAt: null,
    sentAt: null,
    lastErrorCode: options.lastErrorCode ?? null,
    createdAt: options.createdAt ?? new Date(now.getTime() - 1_000),
  };
  const updates: Array<Record<string, unknown>> = [];
  let sends = 0;
  const client = {
    emailOutbox: {
      async findFirst() {
        if (row.status !== 'PENDING' && row.status !== 'PROCESSING') return null;
        return { ...row };
      },
      async updateMany(args: Record<string, any>) {
        const data = args.data as Record<string, unknown>;
        const where = args.where as Record<string, any>;
        if (where.OR) {
          const eligible = where.OR.some((condition: Record<string, any>) => (
            condition.status === 'PENDING'
              ? row.status === 'PENDING' && row.availableAt <= condition.availableAt.lte
              : condition.status === 'PROCESSING'
                && row.status === 'PROCESSING'
                && row.lockedAt !== null
                && row.lockedAt <= condition.lockedAt.lte
          ));
          if (!eligible) return { count: 0 };
        } else if (
          where.id !== row.id
          || where.status !== row.status
          || !(where.lockedAt instanceof Date)
          || row.lockedAt?.getTime() !== where.lockedAt.getTime()
        ) {
          return { count: 0 };
        }
        if (data.status === 'SENT' && options.failSentUpdate) throw new Error('mock status update failure');
        if (!where.OR && data.status !== 'SENT' && options.failRetryUpdate) throw new Error('SECRET_RETRY_PERSISTENCE_FAILURE');
        Object.assign(row, data);
        updates.push({ ...data });
        return { count: 1 };
      },
    },
  } as unknown as PrismaClient;
  const emailDelivery = {
    async send(email: OutboundEmail) {
      sends += 1;
      if (email.idempotencyKey !== row.id) throw new Error('provider idempotency key was not stable');
      if (options.failSend) throw new BrevoDeliveryError('BREVO_UNKNOWN_FAILED');
    },
  } as unknown as BrevoService;
  return { row, updates, get sends() { return sends; }, client, emailDelivery, now };
}

describe('email outbox worker', () => {
  it('claims and delivers one row, then marks it sent with the row UUID as provider idempotency key', async () => {
    const harness = createOutboxHarness();
    const worker = new EmailOutboxWorker(() => harness.client, harness.emailDelivery);
    await worker.processBatch(harness.now);
    assert.equal(harness.sends, 1);
    assert.equal(harness.row.status, 'SENT');
    assert.ok(harness.row.sentAt instanceof Date);
    assert.equal(harness.row.lockedAt, null);
  });

  it('uses the conditional claim to prevent two workers from delivering the same pending row', async () => {
    const harness = createOutboxHarness();
    const worker1 = new EmailOutboxWorker(() => harness.client, harness.emailDelivery);
    const worker2 = new EmailOutboxWorker(() => harness.client, harness.emailDelivery);
    await Promise.all([worker1.processBatch(harness.now), worker2.processBatch(harness.now)]);
    assert.equal(harness.sends, 1);
    assert.equal(harness.row.status, 'SENT');
  });

  it('never claims FAILED outbox records automatically', async () => {
    const harness = createOutboxHarness({ failSend: true });
    harness.row.status = 'FAILED';
    const worker = new EmailOutboxWorker(() => harness.client, harness.emailDelivery);
    await worker.processBatch(harness.now);
    assert.equal(harness.sends, 0);
    assert.equal(harness.row.status, 'FAILED');
  });

  it('retries Brevo failures with backoff and marks the eighth failed attempt terminal', async () => {
    const originalError = console.error;
    const logs: string[] = [];
    console.error = (...args: unknown[]) => logs.push(args.map(String).join(' '));
    try {
      const retry = createOutboxHarness({ failSend: true, attempts: 0 });
      await new EmailOutboxWorker(() => retry.client, retry.emailDelivery).processBatch(retry.now);
      assert.equal(retry.row.status, 'PENDING');
      assert.equal(retry.row.attempts, 1);
      assert.equal(retry.row.lastErrorCode, 'BREVO_UNKNOWN_FAILED');
      assert.equal(retry.row.availableAt.getTime(), retry.now.getTime() + 30_000);
      assert.ok(logs.some((line) => line.includes('BREVO_UNKNOWN_FAILED')));
      assert.equal(logs.some((line) => line.includes('Brevo delivery failed')), false);

      const terminal = createOutboxHarness({ failSend: true, attempts: 7 });
      await new EmailOutboxWorker(() => terminal.client, terminal.emailDelivery).processBatch(terminal.now);
      assert.equal(terminal.row.status, 'FAILED');
      assert.equal(terminal.row.attempts, 8);
    } finally {
      console.error = originalError;
    }
  });

  it('reuses the same outbox UUID as the provider idempotency key on a retry', async () => {
    const harness = createOutboxHarness({ failSend: true });
    const worker = new EmailOutboxWorker(() => harness.client, harness.emailDelivery);
    await worker.processBatch(harness.now);
    assert.equal(harness.row.attempts, 1);
    harness.now.setTime(harness.now.getTime() + 30_000);
    await worker.processBatch(harness.now);
    assert.equal(harness.sends, 2);
    assert.equal(harness.row.status, 'PENDING');
    assert.equal(harness.row.attempts, 2);
  });

  it('does not retry an ambiguous delivery after the conservative 15-minute idempotency window', async () => {
    const harness = createOutboxHarness({
      attempts: 1,
      createdAt: new Date('2026-11-29T11:44:00.000Z'),
      lastErrorCode: 'BREVO_UNKNOWN_FAILED',
    });
    const logs: string[] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => logs.push(args.map(String).join(' '));
    try {
      await new EmailOutboxWorker(() => harness.client, harness.emailDelivery).processBatch(harness.now);
      assert.equal(harness.sends, 0);
      assert.equal(harness.row.status, 'FAILED');
      assert.equal(harness.row.attempts, 1);
      assert.equal(harness.row.lastErrorCode, 'DELIVERY_OUTCOME_UNKNOWN');
      assert.ok(logs.some((line) => line.includes('BREVO_DELIVERY_OUTCOME_UNKNOWN')));
    } finally {
      console.error = originalError;
    }
  });

  it('does not schedule another ambiguous retry when an attempt fails after the TTL', async () => {
    const harness = createOutboxHarness({ createdAt: new Date('2026-11-29T11:44:00.000Z'), failSend: true });
    await new EmailOutboxWorker(() => harness.client, harness.emailDelivery).processBatch(harness.now);
    assert.equal(harness.sends, 1);
    assert.equal(harness.row.status, 'FAILED');
    assert.equal(harness.row.attempts, 0);
    assert.equal(harness.row.lastErrorCode, 'DELIVERY_OUTCOME_UNKNOWN');
  });

  it('does not reclaim a stale processing row and resend after the idempotency TTL', async () => {
    const harness = createOutboxHarness();
    harness.row.status = 'PROCESSING';
    harness.row.lockedAt = new Date(harness.now.getTime() - 16 * 60_000);
    await new EmailOutboxWorker(() => harness.client, harness.emailDelivery).processBatch(harness.now);
    assert.equal(harness.sends, 0);
    assert.equal(harness.row.status, 'FAILED');
    assert.equal(harness.row.lastErrorCode, 'DELIVERY_OUTCOME_UNKNOWN');
  });

  it('leaves a sent message processing if status persistence fails instead of immediately resending', async () => {
    const originalError = console.error;
    const logs: string[] = [];
    console.error = (...args: unknown[]) => logs.push(args.map(String).join(' '));
    try {
      const harness = createOutboxHarness({ failSentUpdate: true });
      await new EmailOutboxWorker(() => harness.client, harness.emailDelivery).processBatch(harness.now);
      assert.equal(harness.sends, 1);
      assert.equal(harness.row.status, 'PROCESSING');
      assert.equal(harness.row.attempts, 0);
      assert.ok(logs.some((line) => line.includes('OUTBOX_STATUS_UPDATE_FAILED')));
      assert.equal(logs.some((line) => line.includes('mock status update failure')), false);
    } finally {
      console.error = originalError;
    }
  });

  it('distinguishes decryption and payload validation failures without logging ciphertext or contents', async () => {
    const originalError = console.error;
    const logs: string[] = [];
    console.error = (...args: unknown[]) => logs.push(args.map(String).join(' '));
    try {
      const decryption = createOutboxHarness({ encryptedData: 'PRIVATE_CIPHERTEXT_MUST_NOT_BE_LOGGED' });
      await new EmailOutboxWorker(() => decryption.client, decryption.emailDelivery).processBatch(decryption.now);
      assert.ok(logs.some((line) => line.includes('OUTBOX_DECRYPTION_FAILED')));
      assert.equal(logs.some((line) => line.includes('PRIVATE_CIPHERTEXT_MUST_NOT_BE_LOGGED')), false);
      assert.equal(decryption.row.status, 'PENDING');
      assert.equal(decryption.row.attempts, 1);

      logs.length = 0;
      const validation = createOutboxHarness({
        encryptedData: encryptOutboxMessage({ to: 'private-recipient@example.test', subject: 'PRIVATE_SUBJECT', text: 'PRIVATE_BODY' }),
      });
      await new EmailOutboxWorker(() => validation.client, validation.emailDelivery).processBatch(validation.now);
      assert.ok(logs.some((line) => line.includes('OUTBOX_VALIDATION_FAILED')));
      assert.equal(logs.join('\n').includes('private-recipient@example.test'), false);
      assert.equal(logs.join('\n').includes('PRIVATE_SUBJECT'), false);
      assert.equal(logs.join('\n').includes('PRIVATE_BODY'), false);
      assert.equal(validation.row.status, 'PENDING');
      assert.equal(validation.row.attempts, 1);
    } finally {
      console.error = originalError;
    }
  });

  it('categorizes failure-state persistence errors without logging the exception message', async () => {
    const harness = createOutboxHarness({ failSend: true, failRetryUpdate: true });
    const originalError = console.error;
    const logs: string[] = [];
    console.error = (...args: unknown[]) => logs.push(args.map(String).join(' '));
    try {
      await assert.rejects(new EmailOutboxWorker(() => harness.client, harness.emailDelivery).processBatch(harness.now));
      assert.ok(logs.some((line) => line.includes('OUTBOX_STATUS_UPDATE_FAILED')));
      assert.equal(logs.join('\n').includes('SECRET_RETRY_PERSISTENCE_FAILURE'), false);
      assert.equal(harness.row.status, 'PROCESSING');
      assert.equal(harness.row.attempts, 0);
    } finally {
      console.error = originalError;
    }
  });

  it('does not query the outbox when Brevo is not configured', async () => {
    const keys = ['BREVO_API_KEY', 'BREVO_SENDER_EMAIL', 'BREVO_SENDER_NAME'] as const;
    const oldValues = keys.map((key) => process.env[key]);
    for (const key of keys) delete process.env[key];
    let clientCalls = 0;
    try {
      await new EmailOutboxWorker(() => {
        clientCalls += 1;
        throw new Error('database client must not be touched');
      }).processBatch();
      assert.equal(clientCalls, 0);
    } finally {
      keys.forEach((key, index) => {
        const value = oldValues[index];
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      });
    }
  });

  it('waits for an in-flight delivery to finish during graceful worker shutdown', async () => {
    const harness = createOutboxHarness();
    let releaseDelivery!: () => void;
    let notifySendStarted!: () => void;
    const sendStarted = new Promise<void>((resolve) => { notifySendStarted = resolve; });
    const deliveryGate = new Promise<void>((resolve) => { releaseDelivery = resolve; });
    const blockedDelivery = {
      async send() {
        notifySendStarted();
        await deliveryGate;
      },
    } as unknown as BrevoService;
    const stop = startEmailOutboxWorker(() => harness.client, blockedDelivery, 60_000);

    await sendStarted;
    let stopped = false;
    const stopping = stop().then(() => { stopped = true; });
    await Promise.resolve();
    assert.equal(stopped, false);
    releaseDelivery();
    await stopping;
    assert.equal(stopped, true);
    assert.equal(harness.row.status, 'SENT');
  });
});
