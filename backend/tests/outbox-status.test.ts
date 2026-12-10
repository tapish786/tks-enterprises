import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { EmailOutboxStatus } from '../src/generated/prisma/enums.js';
import { OUTBOX_STALE_LOCK_MS } from '../src/modules/email/outbox.constants.js';
import { formatOutboxStatusSummary, getOutboxStatusSummary } from '../src/modules/email/outbox-status.js';

describe('read-only EmailOutbox status report', () => {
  it('uses aggregate and metadata-only reads and formats no sensitive outbox fields', async () => {
    const now = new Date('2026-11-29T12:00:00.000Z');
    const countArguments: unknown[] = [];
    let groupByArguments: unknown;
    let findManyArguments: unknown;
    const prisma = {
      emailOutbox: {
        async count(args?: unknown) {
          countArguments.push(args);
          if (!args) return 4;
          const where = (args as { where?: { sentAt?: unknown; OR?: unknown[] } }).where;
          return where?.sentAt ? 1 : 2;
        },
        async groupBy(args: unknown) {
          groupByArguments = args;
          return [
            { status: EmailOutboxStatus.PENDING, _count: { _all: 1 } },
            { status: EmailOutboxStatus.SENT, _count: { _all: 1 } },
            { status: EmailOutboxStatus.FAILED, _count: { _all: 2 } },
          ];
        },
        async findMany(args: unknown) {
          findManyArguments = args;
          return [{
            status: EmailOutboxStatus.FAILED,
            attempts: 3,
            createdAt: new Date('2026-11-29T10:00:00.000Z'),
            sentAt: null,
            availableAt: new Date('2026-11-29T12:30:00.000Z'),
            lastErrorCode: 'BREVO_AUTH_FAILED',
            recipient: 'PRIVATE_RECIPIENT@example.test',
            encryptedData: 'PRIVATE_ENCRYPTED_PAYLOAD',
          }];
        },
      },
    } as unknown as Pick<PrismaClient, 'emailOutbox'>;

    const summary = await getOutboxStatusSummary(prisma, now);
    assert.equal(summary.total, 4);
    assert.deepEqual(summary.countsByStatus, { PENDING: 1, PROCESSING: 0, SENT: 1, FAILED: 2 });
    assert.equal(summary.sentAtCount, 1);
    assert.equal(summary.retryEligibleCount, 2);
    assert.deepEqual(summary.latest, [{
      status: 'FAILED',
      attempts: 3,
      createdAt: new Date('2026-11-29T10:00:00.000Z'),
      sentAt: null,
      nextAttemptAt: new Date('2026-11-29T12:30:00.000Z'),
      lastErrorCode: 'BREVO_AUTH_FAILED',
    }]);

    const findMany = findManyArguments as { take: number; select: Record<string, boolean> };
    assert.equal(findMany.take, 10);
    assert.deepEqual(Object.keys(findMany.select).sort(), ['attempts', 'availableAt', 'createdAt', 'lastErrorCode', 'sentAt', 'status']);
    assert.deepEqual(groupByArguments, { by: ['status'], _count: { _all: true } });

    const retryFilter = countArguments[2] as { where: { OR: Array<Record<string, any>> } };
    assert.deepEqual(retryFilter.where.OR, [
      { status: 'PENDING', availableAt: { lte: now } },
      { status: 'PROCESSING', lockedAt: { lte: new Date(now.getTime() - OUTBOX_STALE_LOCK_MS) } },
    ]);

    const output = formatOutboxStatusSummary(summary);
    assert.match(output, /Total records: 4/);
    assert.match(output, /Retry-eligible now \(queue conditions; provider configuration not checked\): 2/);
    assert.match(output, /NEXT_ATTEMPT_AT/);
    assert.match(output, /BREVO_AUTH_FAILED/);
    assert.equal(output.includes('PRIVATE_RECIPIENT'), false);
    assert.equal(output.includes('PRIVATE_ENCRYPTED_PAYLOAD'), false);
  });
});
