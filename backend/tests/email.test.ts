import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { decryptOutboxMessage, encryptOutboxMessage } from '../src/modules/email/email.crypto.js';
import { categorizeOutboxPollError, EmailOutboxWorker } from '../src/modules/email/outbox.worker.js';
import { categorizeSmtpError, SmtpDeliveryError, SmtpService, type OutboundEmail } from '../src/modules/email/smtp.service.js';

const environmentKeys = [
  'OUTBOX_ENCRYPTION_KEY',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASSWORD',
  'SMTP_FROM',
] as const;
const savedEnvironment = Object.fromEntries(environmentKeys.map((key) => [key, process.env[key]]));

function configureTestEmailEnvironment() {
  process.env.OUTBOX_ENCRYPTION_KEY = Buffer.alloc(32, 17).toString('base64');
  process.env.SMTP_HOST = 'smtp.example.test';
  process.env.SMTP_PORT = '587';
  process.env.SMTP_USER = 'test-user';
  process.env.SMTP_PASSWORD = 'test-password';
  process.env.SMTP_FROM = 'TKS Tests <notifications@example.test>';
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

  it('uses strict TLS, bounded SMTP timeouts, and recreates the transport after config rotation', async () => {
    const transportOptions: Array<Record<string, unknown>> = [];
    const sent: Array<Record<string, unknown>> = [];
    const factory = ((options: Record<string, unknown>) => {
      transportOptions.push(options);
      return { sendMail: async (message: Record<string, unknown>) => { sent.push(message); } };
    }) as unknown as typeof import('nodemailer').createTransport;
    const smtp = new SmtpService(factory);
    const email: OutboundEmail = { to: 'team@example.test', subject: 'Test', text: 'Mocked only' };

    await smtp.send(email);
    assert.equal(transportOptions.length, 1);
    assert.equal(transportOptions[0]?.secure, false);
    assert.equal(transportOptions[0]?.requireTLS, true);
    assert.deepEqual(transportOptions[0]?.tls, { rejectUnauthorized: true });
    assert.equal(transportOptions[0]?.connectionTimeout, 120_000);
    assert.equal(transportOptions[0]?.greetingTimeout, 30_000);
    assert.equal(transportOptions[0]?.socketTimeout, 240_000);
    assert.equal(sent[0]?.messageId, undefined);

    process.env.SMTP_PASSWORD = 'rotated-test-password';
    await smtp.send(email);
    assert.equal(transportOptions.length, 2);
    assert.equal(sent.length, 2);
  });

  it('does not create a transport when SMTP configuration is incomplete or invalid', async () => {
    const oldHost = process.env.SMTP_HOST;
    delete process.env.SMTP_HOST;
    try {
      const smtp = new SmtpService();
      await assert.rejects(
        smtp.send({ to: 'team@example.test', subject: 'Test', text: 'No transport' }),
        (error: unknown) => error instanceof SmtpDeliveryError && error.category === 'SMTP_UNKNOWN_FAILED',
      );
    } finally {
      if (oldHost === undefined) delete process.env.SMTP_HOST;
      else process.env.SMTP_HOST = oldHost;
    }

    process.env.SMTP_PORT = 'invalid';
    await assert.rejects(
      new SmtpService().send({ to: 'team@example.test', subject: 'Test', text: 'No transport' }),
      (error: unknown) => error instanceof SmtpDeliveryError && error.category === 'SMTP_UNKNOWN_FAILED',
    );
    process.env.SMTP_PORT = '587';
  });

  it('maps only known SMTP transport codes to fixed diagnostic categories', () => {
    assert.equal(categorizeSmtpError({ code: 'EAUTH', message: 'secret password rejected' }), 'SMTP_AUTH_FAILED');
    assert.equal(categorizeSmtpError({ code: 'ETLS', message: 'private TLS response' }), 'SMTP_TLS_FAILED');
    assert.equal(categorizeSmtpError({ code: 'ECONNECTION', message: 'private host details' }), 'SMTP_CONNECTION_FAILED');
    assert.equal(categorizeSmtpError({ responseCode: 550, response: 'private recipient response' }), 'SMTP_PROVIDER_REJECTED');
    assert.equal(categorizeSmtpError(new Error('sensitive raw error')), 'SMTP_UNKNOWN_FAILED');
  });

  it('wraps SMTP errors without retaining raw exception messages', async () => {
    const factory = (() => ({
      sendMail: async () => { throw Object.assign(new Error('SECRET_SMTP_RESPONSE'), { code: 'EAUTH' }); },
    })) as unknown as typeof import('nodemailer').createTransport;
    const smtp = new SmtpService(factory);
    await assert.rejects(smtp.send({ to: 'team@example.test', subject: 'Test', text: 'Mocked only' }), (error: unknown) => {
      assert.ok(error instanceof SmtpDeliveryError);
      assert.equal(error.category, 'SMTP_AUTH_FAILED');
      assert.equal(error.message, 'SMTP delivery failed');
      assert.equal(error.message.includes('SECRET_SMTP_RESPONSE'), false);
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
}

function createOutboxHarness(options: {
  attempts?: number;
  failSend?: boolean;
  failSentUpdate?: boolean;
  failRetryUpdate?: boolean;
  encryptedData?: string;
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
    lastErrorCode: null,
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
          const eligible = row.status === 'PENDING' && row.availableAt <= now;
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
  const smtp = {
    async send(email: OutboundEmail) {
      sends += 1;
      if (email.messageId !== `<${row.id}@tks-enterprises.invalid>`) throw new Error('message id was not stable');
      if (options.failSend) throw new Error('mock SMTP failure');
    },
  } as unknown as SmtpService;
  return { row, updates, get sends() { return sends; }, client, smtp, now };
}

describe('email outbox worker', () => {
  it('claims and delivers one row, then marks it sent with a stable message id', async () => {
    const harness = createOutboxHarness();
    const worker = new EmailOutboxWorker(() => harness.client, harness.smtp);
    await worker.processBatch(harness.now);
    assert.equal(harness.sends, 1);
    assert.equal(harness.row.status, 'SENT');
    assert.ok(harness.row.sentAt instanceof Date);
    assert.equal(harness.row.lockedAt, null);
  });

  it('uses the conditional claim to prevent two workers from delivering the same pending row', async () => {
    const harness = createOutboxHarness();
    const worker1 = new EmailOutboxWorker(() => harness.client, harness.smtp);
    const worker2 = new EmailOutboxWorker(() => harness.client, harness.smtp);
    await Promise.all([worker1.processBatch(harness.now), worker2.processBatch(harness.now)]);
    assert.equal(harness.sends, 1);
    assert.equal(harness.row.status, 'SENT');
  });

  it('retries SMTP failures with backoff and marks the eighth failed attempt terminal', async () => {
    const originalError = console.error;
    const logs: string[] = [];
    console.error = (...args: unknown[]) => logs.push(args.map(String).join(' '));
    try {
      const retry = createOutboxHarness({ failSend: true, attempts: 0 });
      await new EmailOutboxWorker(() => retry.client, retry.smtp).processBatch(retry.now);
      assert.equal(retry.row.status, 'PENDING');
      assert.equal(retry.row.attempts, 1);
      assert.equal(retry.row.lastErrorCode, 'DELIVERY_FAILED');
      assert.equal(retry.row.availableAt.getTime(), retry.now.getTime() + 30_000);
      assert.ok(logs.some((line) => line.includes('SMTP_UNKNOWN_FAILED')));
      assert.equal(logs.some((line) => line.includes('mock SMTP failure')), false);

      const terminal = createOutboxHarness({ failSend: true, attempts: 7 });
      await new EmailOutboxWorker(() => terminal.client, terminal.smtp).processBatch(terminal.now);
      assert.equal(terminal.row.status, 'FAILED');
      assert.equal(terminal.row.attempts, 8);
    } finally {
      console.error = originalError;
    }
  });

  it('leaves a sent message processing if status persistence fails instead of immediately resending', async () => {
    const originalError = console.error;
    const logs: string[] = [];
    console.error = (...args: unknown[]) => logs.push(args.map(String).join(' '));
    try {
      const harness = createOutboxHarness({ failSentUpdate: true });
      await new EmailOutboxWorker(() => harness.client, harness.smtp).processBatch(harness.now);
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
      await new EmailOutboxWorker(() => decryption.client, decryption.smtp).processBatch(decryption.now);
      assert.ok(logs.some((line) => line.includes('OUTBOX_DECRYPTION_FAILED')));
      assert.equal(logs.some((line) => line.includes('PRIVATE_CIPHERTEXT_MUST_NOT_BE_LOGGED')), false);
      assert.equal(decryption.row.status, 'PENDING');
      assert.equal(decryption.row.attempts, 1);

      logs.length = 0;
      const validation = createOutboxHarness({
        encryptedData: encryptOutboxMessage({ to: 'private-recipient@example.test', subject: 'PRIVATE_SUBJECT', text: 'PRIVATE_BODY' }),
      });
      await new EmailOutboxWorker(() => validation.client, validation.smtp).processBatch(validation.now);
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
      await assert.rejects(new EmailOutboxWorker(() => harness.client, harness.smtp).processBatch(harness.now));
      assert.ok(logs.some((line) => line.includes('OUTBOX_STATUS_UPDATE_FAILED')));
      assert.equal(logs.join('\n').includes('SECRET_RETRY_PERSISTENCE_FAILURE'), false);
      assert.equal(harness.row.status, 'PROCESSING');
      assert.equal(harness.row.attempts, 0);
    } finally {
      console.error = originalError;
    }
  });

  it('does not query the outbox when SMTP is not configured', async () => {
    const oldValues = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM'].map((key) => process.env[key]);
    for (const key of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM']) delete process.env[key];
    let clientCalls = 0;
    try {
      await new EmailOutboxWorker(() => {
        clientCalls += 1;
        throw new Error('database client must not be touched');
      }).processBatch();
      assert.equal(clientCalls, 0);
    } finally {
      ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM'].forEach((key, index) => {
        const value = oldValues[index];
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      });
    }
  });
});
