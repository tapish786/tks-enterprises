import type { PrismaClient } from '../../generated/prisma/client.js';
import { EmailOutboxStatus } from '../../generated/prisma/enums.js';
import { OUTBOX_STALE_LOCK_MS } from './outbox.constants.js';

type OutboxStatusClient = Pick<PrismaClient, 'emailOutbox'>;

export interface OutboxStatusRecord {
  status: string;
  attempts: number;
  createdAt: Date;
  sentAt: Date | null;
  nextAttemptAt: Date;
}

export interface OutboxStatusSummary {
  total: number;
  countsByStatus: Record<string, number>;
  sentAtCount: number;
  /** Rows meeting the worker's database eligibility conditions; SMTP configuration is not checked. */
  retryEligibleCount: number;
  latest: OutboxStatusRecord[];
}

/** Read-only aggregate and metadata queries. Sensitive outbox fields are never selected. */
export async function getOutboxStatusSummary(
  prisma: OutboxStatusClient,
  now = new Date(),
): Promise<OutboxStatusSummary> {
  const staleBefore = new Date(now.getTime() - OUTBOX_STALE_LOCK_MS);
  const [total, grouped, sentAtCount, retryEligibleCount, latestRows] = await Promise.all([
    prisma.emailOutbox.count(),
    prisma.emailOutbox.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.emailOutbox.count({ where: { sentAt: { not: null } } }),
    prisma.emailOutbox.count({
      where: {
        OR: [
          { status: 'PENDING', availableAt: { lte: now } },
          { status: 'PROCESSING', lockedAt: { lte: staleBefore } },
        ],
      },
    }),
    prisma.emailOutbox.findMany({
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { status: true, attempts: true, createdAt: true, sentAt: true, availableAt: true },
    }),
  ]);

  const countsByStatus: Record<string, number> = Object.fromEntries(
    Object.values(EmailOutboxStatus).map((status) => [status, 0]),
  );
  for (const group of grouped) countsByStatus[group.status] = group._count._all;

  return {
    total,
    countsByStatus,
    sentAtCount,
    retryEligibleCount,
    latest: latestRows.map((row) => ({
      status: row.status,
      attempts: row.attempts,
      createdAt: row.createdAt,
      sentAt: row.sentAt,
      nextAttemptAt: row.availableAt,
    })),
  };
}

function formatTimestamp(value: Date | null): string {
  return value === null ? '-' : value.toISOString();
}

export function formatOutboxStatusSummary(summary: OutboxStatusSummary): string {
  const lines = [
    'EmailOutbox status (read-only)',
    `Total records: ${summary.total}`,
    'Counts by status:',
    ...Object.entries(summary.countsByStatus).map(([status, count]) => `  ${status}: ${count}`),
    `Records with sentAt: ${summary.sentAtCount}`,
    `Retry-eligible now (queue conditions; SMTP not checked): ${summary.retryEligibleCount}`,
    'Latest 10 records:',
    'STATUS | ATTEMPTS | CREATED_AT | SENT_AT | NEXT_ATTEMPT_AT',
  ];

  for (const record of summary.latest) {
    lines.push([
      record.status,
      String(record.attempts),
      record.createdAt.toISOString(),
      formatTimestamp(record.sentAt),
      record.nextAttemptAt.toISOString(),
    ].join(' | '));
  }

  if (summary.latest.length === 0) lines.push('(no records)');
  return lines.join('\n');
}
