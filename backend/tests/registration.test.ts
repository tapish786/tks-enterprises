import assert from 'node:assert/strict';
import express from 'express';
import { createServer, type Server } from 'node:http';
import { after, describe, it } from 'node:test';
import argon2 from 'argon2';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { createApp } from '../src/app.js';
import { decryptOutboxMessage } from '../src/modules/email/email.crypto.js';
import { PrismaRegistrationRepository } from '../src/modules/auth/registration.repository.js';
import { createRegistrationRouter } from '../src/modules/auth/registration.router.js';
import {
  hashVerificationCode,
  VERIFICATION_MAX_ATTEMPTS,
  VERIFICATION_RESEND_COOLDOWN_MS,
  VERIFICATION_TTL_MS,
} from '../src/modules/auth/registration.crypto.js';
import { RegistrationService, type RegistrationRepository } from '../src/modules/auth/registration.service.js';

const originalOtpSecret = process.env.OTP_HMAC_SECRET;
const originalOutboxKey = process.env.OUTBOX_ENCRYPTION_KEY;
process.env.OTP_HMAC_SECRET = 'registration-test-otp-hmac-secret-at-least-32-bytes';
process.env.OUTBOX_ENCRYPTION_KEY = Buffer.alloc(32, 31).toString('base64');

const requestInput = {
  displayName: 'Test Customer',
  email: 'customer@example.test',
  password: 'a sufficiently long test password',
};

after(() => {
  restoreEnvironment('OTP_HMAC_SECRET', originalOtpSecret);
  restoreEnvironment('OUTBOX_ENCRYPTION_KEY', originalOutboxKey);
});

describe('customer registration workflow', () => {
  it('uses Argon2id by default and never passes the plaintext password to persistence', async () => {
    let persistedHash = '';
    const repository: RegistrationRepository = {
      async createPendingCustomer(input) { persistedHash = input.passwordHash; },
      async verifyEmail() { return false; },
      async findPendingChallengeId() { return null; },
      async resendVerification() {},
    };

    await new RegistrationService(repository).register(requestInput);

    assert.match(persistedHash, /^\$argon2id\$/);
    assert.equal(persistedHash.includes(requestInput.password), false);
    assert.equal(await argon2.verify(persistedHash, requestInput.password), true);
  });

  it('creates a pending customer and encrypted OTP outbox payload through the public API', async () => {
    const writes: Parameters<RegistrationRepository['createPendingCustomer']>[0][] = [];
    const server = await startApp(createApp({ registrationRepository: {
      async createPendingCustomer(input) {
        assert.equal(input.email, 'customer@example.test');
        assert.equal(input.displayName, 'Test Customer');
        assert.match(input.passwordHash, /^\$argon2id\$/);
        writes.push(input);
      },
      async verifyEmail() { return true; },
      async findPendingChallengeId() { return null; },
      async resendVerification() {},
    } }));

    try {
      const response = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          // Simulate the client address forwarded by Render's trusted ingress.
          'X-Forwarded-For': '198.51.100.42',
        },
        body: JSON.stringify({ ...requestInput, email: ' CUSTOMER@Example.Test ' }),
      });
      assert.equal(response.status, 202);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      const result = await response.json() as { success: boolean; data: { message: string } };
      assert.equal(result.success, true);
      assert.match(result.data.message, /verification code shortly/);
      assert.equal(JSON.stringify(result).includes(requestInput.password), false);
      assert.equal(writes.length, 1);

      const saved = writes[0];
      assert.equal(saved.email, 'customer@example.test');
      assert.notEqual(saved.passwordHash, requestInput.password);
      assert.equal(await argon2.verify(saved.passwordHash, requestInput.password), true);
      assert.equal(saved.codeHash.length, 64);
      assert.equal(saved.expiresAt.getTime() - saved.now.getTime(), VERIFICATION_TTL_MS);
      assert.match(saved.challengeId, /^[0-9a-f-]{36}$/i);
      assert.match(saved.outboxIdempotencyKey, /^verification:/);

      const email = decryptOutboxMessage<{ to: string; subject: string; text: string }>(saved.encryptedEmail);
      const code = email.text.match(/code is (\d{6})\./)?.[1];
      assert.equal(email.to, 'customer@example.test');
      assert.equal(email.subject, 'Verify your TKS Enterprises account');
      assert.ok(code);
      assert.equal(saved.codeHash, hashVerificationCode(saved.challengeId, code));
      assert.equal(JSON.stringify(result).includes(code), false);
      assert.equal(saved.encryptedEmail.includes(code), false);
    } finally {
      await closeServer(server.server);
    }
  });

  it('keeps duplicate registrations generic and does not create a second challenge or outbox row', async () => {
    const savedEmails = new Set<string>();
    let createdRows = 0;
    const repository: RegistrationRepository = {
      async createPendingCustomer(input) {
        if (savedEmails.has(input.email)) return;
        savedEmails.add(input.email);
        createdRows += 1;
      },
      async verifyEmail() { return false; },
      async findPendingChallengeId() { return null; },
      async resendVerification() {},
    };
    const server = await startServer(createRegistrationRouter(
      new RegistrationService(repository, async () => '$argon2id$test-password-hash'),
    ));

    try {
      const submit = () => fetch(`${server.baseUrl}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestInput),
      });
      const first = await submit();
      const duplicate = await submit();
      assert.equal(first.status, 202);
      assert.equal(duplicate.status, 202);
      assert.deepEqual(await first.json(), await duplicate.json());
      assert.equal(createdRows, 1);
    } finally {
      await closeServer(server.server);
    }
  });

  it('rejects invalid registration fields before repository work', async () => {
    let writes = 0;
    const service = new RegistrationService({
      async createPendingCustomer() { writes += 1; },
      async verifyEmail() { return false; },
      async findPendingChallengeId() { return null; },
      async resendVerification() {},
    }, async () => '$argon2id$test-password-hash');
    const server = await startServer(createRegistrationRouter(service));

    try {
      const response = await fetch(`${server.baseUrl}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...requestInput, password: 'short' }),
      });
      assert.equal(response.status, 400);
      assert.equal(writes, 0);
    } finally {
      await closeServer(server.server);
    }
  });
});

describe('Prisma registration repository contract', () => {
  it('requires the CUSTOMER role and creates user, challenge, and outbox in one transaction', async () => {
    const calls: string[] = [];
    const now = new Date('2026-12-02T12:00:00.000Z');
    const input: Parameters<RegistrationRepository['createPendingCustomer']>[0] = {
      ...requestInput,
      email: 'customer@example.test',
      passwordHash: '$argon2id$hash',
      challengeId: '00000000-0000-4000-8000-000000000001',
      codeHash: 'a'.repeat(64),
      expiresAt: new Date(now.getTime() + VERIFICATION_TTL_MS),
      now,
      outboxIdempotencyKey: 'verification:challenge:test',
      encryptedEmail: 'encrypted-test-payload',
    };
    const prisma = {
      async $transaction<T>(callback: (transaction: any) => Promise<T>) {
        return callback({
          role: { async findUnique(args: any) {
            calls.push('role');
            assert.deepEqual(args, { where: { code: 'CUSTOMER' }, select: { id: true } });
            return { id: 'customer-role-id' };
          } },
          user: {
            async findFirst(args: any) {
              calls.push('duplicate-check');
              assert.equal(args.where.email.mode, 'insensitive');
              return null;
            },
            async create(args: any) {
              calls.push('user');
              assert.equal(args.data.roleId, 'customer-role-id');
              assert.equal(args.data.status, 'PENDING_VERIFICATION');
              assert.equal(args.data.passwordHash, input.passwordHash);
              assert.deepEqual(args.data.emailVerificationChallenge.create, {
                id: input.challengeId,
                codeHash: input.codeHash,
                expiresAt: input.expiresAt,
                lastSentAt: now,
                createdAt: now,
              });
            },
          },
          emailOutbox: { async create(args: any) {
            calls.push('outbox');
            assert.equal(args.data.kind, 'EMAIL_VERIFICATION');
            assert.equal(args.data.challengeId, input.challengeId);
            assert.equal(args.data.recipient, input.email);
            assert.equal(args.data.encryptedData, input.encryptedEmail);
            assert.equal(args.data.idempotencyKey, input.outboxIdempotencyKey);
          } },
        });
      },
    } as unknown as PrismaClient;

    await new PrismaRegistrationRepository(() => prisma).createPendingCustomer(input);
    assert.deepEqual(calls, ['role', 'duplicate-check', 'user', 'outbox']);
  });

  it('does not write a user or outbox when CUSTOMER is absent', async () => {
    let writes = 0;
    const prisma = {
      async $transaction<T>(callback: (transaction: any) => Promise<T>) {
        return callback({
          role: { async findUnique() { return null; } },
          user: {
            async findFirst() { return null; },
            async create() { writes += 1; },
          },
          emailOutbox: { async create() { writes += 1; } },
        });
      },
    } as unknown as PrismaClient;
    const input = {
      ...requestInput,
      passwordHash: '$argon2id$hash',
      challengeId: '00000000-0000-4000-8000-000000000001',
      codeHash: 'a'.repeat(64),
      expiresAt: new Date(),
      now: new Date(),
      outboxIdempotencyKey: 'verification:test',
      encryptedEmail: 'encrypted-test-payload',
    };

    await assert.rejects(
      new PrismaRegistrationRepository(() => prisma).createPendingCustomer(input),
      /CUSTOMER role is not provisioned/,
    );
    assert.equal(writes, 0);
  });

  it('propagates an outbox insert failure so the registration transaction rolls back', async () => {
    const now = new Date('2026-12-02T12:00:00.000Z');
    let userCreated = false;
    let transactionRolledBack = false;
    const input: Parameters<RegistrationRepository['createPendingCustomer']>[0] = {
      ...requestInput,
      passwordHash: '$argon2id$hash',
      challengeId: '00000000-0000-4000-8000-000000000099',
      codeHash: 'a'.repeat(64),
      expiresAt: new Date(now.getTime() + VERIFICATION_TTL_MS),
      now,
      outboxIdempotencyKey: 'verification:rollback-test',
      encryptedEmail: 'encrypted-test-payload',
    };
    const prisma = {
      async $transaction<T>(callback: (transaction: any) => Promise<T>) {
        try {
          return await callback({
            role: { async findUnique() { return { id: 'customer-role-id' }; } },
            user: {
              async findFirst() { return null; },
              async create() { userCreated = true; },
            },
            emailOutbox: { async create() { throw new Error('mock outbox insert failed'); } },
          });
        } catch (error) {
          transactionRolledBack = true;
          throw error;
        }
      },
    } as unknown as PrismaClient;

    await assert.rejects(new PrismaRegistrationRepository(() => prisma).createPendingCustomer(input), /mock outbox insert failed/);
    assert.equal(userCreated, true);
    assert.equal(transactionRolledBack, true);
  });

  it('activates a pending user once, consumes the OTP, and rejects replay', async () => {
    const challengeId = '00000000-0000-4000-8000-000000000011';
    const now = new Date('2026-12-02T12:00:00.000Z');
    const code = '042781';
    const state = {
      attempts: 0,
      consumedAt: null as Date | null,
      expiresAt: new Date(now.getTime() + VERIFICATION_TTL_MS),
      codeHash: hashVerificationCode(challengeId, code),
      userStatus: 'PENDING_VERIFICATION',
      emailVerifiedAt: null as Date | null,
    };
    const prisma = verificationPrisma(state, challengeId, now);
    const repository = new PrismaRegistrationRepository(() => prisma);

    const outcomes = await Promise.all([
      repository.verifyEmail({ email: requestInput.email, code, now }),
      repository.verifyEmail({ email: requestInput.email, code, now }),
    ]);

    assert.deepEqual(outcomes.sort(), [false, true]);
    assert.ok(state.consumedAt);
    assert.equal(state.userStatus, 'ACTIVE');
    assert.equal(state.emailVerifiedAt?.getTime(), now.getTime());
  });

  it('increments wrong-code attempts and rejects expired, consumed, and exhausted challenges', async () => {
    const challengeId = '00000000-0000-4000-8000-000000000012';
    const now = new Date('2026-12-02T12:00:00.000Z');
    const fresh = {
      attempts: 0,
      consumedAt: null as Date | null,
      expiresAt: new Date(now.getTime() + VERIFICATION_TTL_MS),
      codeHash: hashVerificationCode(challengeId, '123456'),
      userStatus: 'PENDING_VERIFICATION',
      emailVerifiedAt: null as Date | null,
    };
    const repository = new PrismaRegistrationRepository(() => verificationPrisma(fresh, challengeId, now));
    assert.equal(await repository.verifyEmail({ email: requestInput.email, code: '000000', now }), false);
    assert.equal(fresh.attempts, 1);

    const unavailable = [
      { ...fresh, expiresAt: new Date(now.getTime() - 1) },
      { ...fresh, consumedAt: now },
      { ...fresh, attempts: VERIFICATION_MAX_ATTEMPTS },
    ];
    for (const state of unavailable) {
      const blocked = new PrismaRegistrationRepository(() => verificationPrisma(state, challengeId, now));
      assert.equal(await blocked.verifyEmail({ email: requestInput.email, code: '123456', now }), false);
    }
  });

  it('enforces resend cooldown before creating a replacement outbox row', async () => {
    const now = new Date('2026-12-02T12:00:00.000Z');
    let outboxCreates = 0;
    const prisma = {
      async $transaction<T>(callback: (transaction: any) => Promise<T>) {
        return callback({
          user: { async findFirst() {
            return { email: requestInput.email, emailVerificationChallenge: { id: 'challenge-id' } };
          } },
          emailVerificationChallenge: { async updateMany(args: any) {
            assert.equal(args.where.lastSentAt.lte.getTime(), now.getTime() - VERIFICATION_RESEND_COOLDOWN_MS);
            return { count: 0 };
          } },
          emailOutbox: {
            async updateMany() { return { count: 0 }; },
            async create() { outboxCreates += 1; },
          },
        });
      },
    } as unknown as PrismaClient;
    await new PrismaRegistrationRepository(() => prisma).resendVerification({
      email: requestInput.email,
      challengeId: 'challenge-id',
      codeHash: 'b'.repeat(64),
      expiresAt: new Date(now.getTime() + VERIFICATION_TTL_MS),
      now,
      outboxIdempotencyKey: 'verification:replacement',
      encryptedEmail: 'encrypted-test-payload',
    });
    assert.equal(outboxCreates, 0);
  });
});

describe('verification and resend API with Prisma repository implementation', () => {
  it('verifies the HMAC code, activates once, and rejects replay with the public API contract', async () => {
    const challengeId = '00000000-0000-4000-8000-000000000021';
    const now = new Date();
    const code = '042781';
    const state = {
      attempts: 0,
      consumedAt: null as Date | null,
      expiresAt: new Date(now.getTime() + VERIFICATION_TTL_MS),
      codeHash: hashVerificationCode(challengeId, code),
      userStatus: 'PENDING_VERIFICATION',
      emailVerifiedAt: null as Date | null,
    };
    const repository = new PrismaRegistrationRepository(() => verificationPrisma(state, challengeId, now));
    const server = await startApp(createApp({ registrationRepository: repository }));

    try {
      const submit = () => fetch(`${server.baseUrl}/api/v1/auth/verify-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: ' CUSTOMER@Example.Test ', code }),
      });
      const response = await submit();
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        success: true,
        data: { message: 'Email verified. You can now sign in.' },
      });
      assert.equal(state.userStatus, 'ACTIVE');
      assert.ok(state.consumedAt);

      const replay = await submit();
      assert.equal(replay.status, 400);
      assert.deepEqual(await replay.json(), {
        success: false,
        error: { message: 'The verification code is invalid or expired.' },
      });
    } finally {
      await closeServer(server.server);
    }
  });

  it('returns the generic expired-code response without activating an expired challenge', async () => {
    const challengeId = '00000000-0000-4000-8000-000000000022';
    const now = new Date();
    const state = {
      attempts: 0,
      consumedAt: null as Date | null,
      expiresAt: new Date(now.getTime() - 1),
      codeHash: hashVerificationCode(challengeId, '042781'),
      userStatus: 'PENDING_VERIFICATION',
      emailVerifiedAt: null as Date | null,
    };
    const repository = new PrismaRegistrationRepository(() => verificationPrisma(state, challengeId, now));
    const server = await startApp(createApp({ registrationRepository: repository }));

    try {
      const response = await fetch(`${server.baseUrl}/api/v1/auth/verify-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: requestInput.email, code: '042781' }),
      });
      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), {
        success: false,
        error: { message: 'The verification code is invalid or expired.' },
      });
      assert.equal(state.userStatus, 'PENDING_VERIFICATION');
      assert.equal(state.attempts, 0);
    } finally {
      await closeServer(server.server);
    }
  });

  it('resends a fresh code after cooldown and atomically replaces the current challenge payload', async () => {
    const challengeId = '00000000-0000-4000-8000-000000000023';
    const challenge = {
      id: challengeId,
      codeHash: hashVerificationCode(challengeId, '111111'),
      expiresAt: new Date(Date.now() + VERIFICATION_TTL_MS),
      attempts: 2,
      lastSentAt: new Date(Date.now() - VERIFICATION_RESEND_COOLDOWN_MS - 1_000),
      consumedAt: null as Date | null,
    };
    const outboxRows: Array<Record<string, unknown>> = [];
    let supersededPendingCount = 0;
    const prisma = {
      emailVerificationChallenge: { async findFirst() { return { id: challengeId }; } },
      async $transaction<T>(callback: (transaction: any) => Promise<T>) {
        return callback({
          user: { async findFirst() {
            return { email: requestInput.email, emailVerificationChallenge: challenge };
          } },
          emailVerificationChallenge: { async updateMany(args: any) {
            assert.equal(challenge.lastSentAt.getTime() <= args.where.lastSentAt.lte.getTime(), true);
            Object.assign(challenge, args.data);
            return { count: 1 };
          } },
          emailOutbox: {
            async updateMany() { supersededPendingCount += 1; return { count: 0 }; },
            async create(args: any) { outboxRows.push(args.data); return { id: 'outbox-1' }; },
          },
        });
      },
    } as unknown as PrismaClient;
    const server = await startServer(createRegistrationRouter(new RegistrationService(
      new PrismaRegistrationRepository(() => prisma),
    )));

    try {
      const response = await fetch(`${server.baseUrl}/resend-verification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: ' CUSTOMER@Example.Test ' }),
      });
      assert.equal(response.status, 202);
      const result = await response.json() as { success: boolean; data: { message: string } };
      assert.equal(result.success, true);
      assert.match(result.data.message, /verification code shortly/);
      assert.equal(outboxRows.length, 1);
      assert.equal(outboxRows[0].kind, 'EMAIL_VERIFICATION');
      assert.equal(outboxRows[0].challengeId, challengeId);
      assert.equal(supersededPendingCount, 1);

      const email = decryptOutboxMessage<{ text: string }>(String(outboxRows[0].encryptedData));
      const code = email.text.match(/code is (\d{6})\./)?.[1];
      assert.ok(code);
      assert.equal(challenge.codeHash, hashVerificationCode(challengeId, code));
      assert.equal(challenge.attempts, 0);
      assert.equal(challenge.consumedAt, null);
      assert.equal(challenge.expiresAt.getTime() - challenge.lastSentAt.getTime(), VERIFICATION_TTL_MS);
      assert.equal(JSON.stringify(result).includes(code), false);
    } finally {
      await closeServer(server.server);
    }
  });
});

function verificationPrisma(
  state: {
    attempts: number;
    consumedAt: Date | null;
    expiresAt: Date;
    codeHash: string;
    userStatus: string;
    emailVerifiedAt: Date | null;
  },
  challengeId: string,
  now: Date,
): PrismaClient {
  const transaction = {
    user: {
      async findFirst() {
        return state.userStatus === 'PENDING_VERIFICATION' ? {
          id: 'user-id',
          status: state.userStatus,
          emailVerificationChallenge: {
            id: challengeId,
            attempts: state.attempts,
            consumedAt: state.consumedAt,
            expiresAt: state.expiresAt,
            codeHash: state.codeHash,
          },
        } : null;
      },
      async updateMany(args: any) {
        if (state.userStatus !== args.where.status || state.emailVerifiedAt !== null) return { count: 0 };
        state.userStatus = args.data.status;
        state.emailVerifiedAt = args.data.emailVerifiedAt;
        return { count: 1 };
      },
    },
    emailVerificationChallenge: {
      async updateMany(args: any) {
        if (
          state.consumedAt !== null
          || state.expiresAt <= now
          || state.attempts >= VERIFICATION_MAX_ATTEMPTS
          || args.where.consumedAt !== null
          || (args.where.codeHash !== undefined && state.codeHash !== args.where.codeHash)
        ) return { count: 0 };
        if (args.data.attempts?.increment) {
          state.attempts += args.data.attempts.increment;
        } else {
          state.consumedAt = args.data.consumedAt;
        }
        return { count: 1 };
      },
    },
  };
  return {
    async $transaction<T>(callback: (transaction: any) => Promise<T>) {
      return callback(transaction);
    },
  } as unknown as PrismaClient;
}

async function startServer(router: express.Router) {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/auth', router);
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return { server, baseUrl: `http://127.0.0.1:${address.port}/api/v1/auth` };
}

async function startApp(app: express.Express) {
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
}

function restoreEnvironment(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
