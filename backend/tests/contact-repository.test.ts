import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { PrismaContactRepository } from '../src/modules/contact/contact.repository.js';
import { ContactSubmissionConflictError, type ContactRepository } from '../src/modules/contact/contact.service.js';

const input: Parameters<ContactRepository['create']>[0] = {
  enquiry: {
    name: 'Customer Name',
    email: 'customer@example.test',
    service: 'Web Development',
    message: 'Please contact me about a new website project.',
  },
  enquiryId: '00000000-0000-4000-8000-000000000201',
  idempotencyKey: '00000000-0000-4000-8000-000000000202',
  requestHash: 'a'.repeat(64),
  outboxIdempotencyKey: 'contact:00000000-0000-4000-8000-000000000201',
  encryptedNotification: 'ciphertext',
  recipient: 'team@example.test',
  now: new Date('2026-11-29T12:00:00.000Z'),
};

describe('Prisma contact repository contract', () => {
  it('creates the enquiry and outbox row in one transaction', async () => {
    const operations: string[] = [];
    let transactionCalls = 0;
    const prisma = {
      async $transaction(callback: (tx: any) => Promise<unknown>) {
        transactionCalls += 1;
        return callback({
          contactEnquiry: {
            async create(args: any) {
              operations.push('enquiry');
              assert.equal(args.data.id, input.enquiryId);
              assert.equal(args.data.idempotencyKey, input.idempotencyKey);
              assert.equal(args.data.requestHash, input.requestHash);
              return { id: input.enquiryId, createdAt: input.now };
            },
          },
          emailOutbox: {
            async create(args: any) {
              operations.push('outbox');
              assert.equal(args.data.kind, 'CONTACT_NOTIFICATION');
              assert.equal(args.data.enquiryId, input.enquiryId);
              assert.equal(args.data.idempotencyKey, input.outboxIdempotencyKey);
              assert.equal(args.data.encryptedData, input.encryptedNotification);
            },
          },
        });
      },
      contactEnquiry: { async findUnique() { return null; } },
    } as unknown as PrismaClient;
    const repository = new PrismaContactRepository(() => prisma);

    const result = await repository.create(input);
    assert.equal(transactionCalls, 1);
    assert.deepEqual(operations, ['enquiry', 'outbox']);
    assert.deepEqual(result, { id: input.enquiryId, createdAt: input.now, duplicate: false });
  });

  it('returns the original result for a matching idempotency retry', async () => {
    const originalDate = new Date('2026-11-28T12:00:00.000Z');
    const prisma = {
      async $transaction() { throw { code: 'P2002' }; },
      contactEnquiry: {
        async findUnique(args: any) {
          assert.equal(args.where.idempotencyKey, input.idempotencyKey);
          return { id: input.enquiryId, createdAt: originalDate, requestHash: input.requestHash };
        },
      },
    } as unknown as PrismaClient;
    const result = await new PrismaContactRepository(() => prisma).create(input);
    assert.deepEqual(result, { id: input.enquiryId, createdAt: originalDate, duplicate: true });
  });

  it('rejects reuse of an idempotency key with a different request hash', async () => {
    const prisma = {
      async $transaction() { throw { code: 'P2002' }; },
      contactEnquiry: {
        async findUnique() {
          return { id: input.enquiryId, createdAt: input.now, requestHash: 'b'.repeat(64) };
        },
      },
    } as unknown as PrismaClient;
    await assert.rejects(
      new PrismaContactRepository(() => prisma).create(input),
      (error) => error instanceof ContactSubmissionConflictError && error.status === 409,
    );
  });

  it('propagates a failed outbox insert so the enclosing transaction can roll back the enquiry', async () => {
    const prisma = {
      async $transaction(callback: (tx: any) => Promise<unknown>) {
        return callback({
          contactEnquiry: { async create() { return { id: input.enquiryId, createdAt: input.now }; } },
          emailOutbox: { async create() { throw new Error('mock outbox failure'); } },
        });
      },
      contactEnquiry: { async findUnique() { return null; } },
    } as unknown as PrismaClient;
    await assert.rejects(new PrismaContactRepository(() => prisma).create(input), /mock outbox failure/);
  });
});
