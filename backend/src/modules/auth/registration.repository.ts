import type { PrismaClient } from '../../generated/prisma/client.js';
import { timingSafeEqual } from 'node:crypto';
import { logSafeDiagnostic } from '../../diagnostics.js';
import { hashVerificationCode, VERIFICATION_MAX_ATTEMPTS, VERIFICATION_RESEND_COOLDOWN_MS } from './registration.crypto.js';
import type { RegistrationRepository } from './registration.service.js';

export class PrismaRegistrationRepository implements RegistrationRepository {
  constructor(private readonly getClient: () => PrismaClient) {}

  async createPendingCustomer(input: Parameters<RegistrationRepository['createPendingCustomer']>[0]): Promise<void> {
    const prisma = this.getClient();
    let enqueued = false;
    try {
      enqueued = await prisma.$transaction(async (transaction) => {
        const customerRole = await transaction.role.findUnique({ where: { code: 'CUSTOMER' }, select: { id: true } });
        if (!customerRole) throw new Error('CUSTOMER role is not provisioned.');
        const existing = await transaction.user.findFirst({
          where: { email: { equals: input.email, mode: 'insensitive' } },
          select: { id: true },
        });
        if (existing) return false;
        await transaction.user.create({
          data: {
            email: input.email,
            displayName: input.displayName,
            passwordHash: input.passwordHash,
            roleId: customerRole.id,
            status: 'PENDING_VERIFICATION',
            emailVerificationChallenge: {
              create: {
                id: input.challengeId,
                codeHash: input.codeHash,
                expiresAt: input.expiresAt,
                lastSentAt: input.now,
                createdAt: input.now,
              },
            },
          },
        });
        await transaction.emailOutbox.create({
          data: {
            kind: 'EMAIL_VERIFICATION',
            recipient: input.email,
            encryptedData: input.encryptedEmail,
            idempotencyKey: input.outboxIdempotencyKey,
            challengeId: input.challengeId,
            createdAt: input.now,
          },
        });
        return true;
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        logSafeDiagnostic('Registration request was not enqueued', 'AUTH_REGISTRATION_NOT_ENQUEUED', {
          correlationId: input.challengeId,
        });
        return;
      }
      throw error;
    }
    logSafeDiagnostic(
      enqueued ? 'Registration verification email was enqueued' : 'Registration request was not enqueued',
      enqueued ? 'AUTH_REGISTRATION_OUTBOX_ENQUEUED' : 'AUTH_REGISTRATION_NOT_ENQUEUED',
      { correlationId: input.challengeId },
    );
  }

  async verifyEmail(input: { email: string; code: string; now: Date }): Promise<boolean> {
    const prisma = this.getClient();
    try {
      return await prisma.$transaction(async (transaction) => {
        const user = await transaction.user.findFirst({
        where: { email: { equals: input.email, mode: 'insensitive' }, status: 'PENDING_VERIFICATION' },
        include: { emailVerificationChallenge: true },
      });
      const challenge = user?.emailVerificationChallenge;
      if (!user || !challenge || challenge.consumedAt || challenge.expiresAt <= input.now || challenge.attempts >= VERIFICATION_MAX_ATTEMPTS) {
        return false;
      }
      const codeHash = hashVerificationCode(challenge.id, input.code);
      if (!sameHash(codeHash, challenge.codeHash)) {
        await transaction.emailVerificationChallenge.updateMany({
          where: {
            id: challenge.id,
            consumedAt: null,
            expiresAt: { gt: input.now },
            attempts: { lt: VERIFICATION_MAX_ATTEMPTS },
          },
          data: { attempts: { increment: 1 } },
        });
        return false;
      }
      const consumed = await transaction.emailVerificationChallenge.updateMany({
        where: {
          id: challenge.id,
          codeHash,
          consumedAt: null,
          expiresAt: { gt: input.now },
          attempts: { lt: VERIFICATION_MAX_ATTEMPTS },
        },
        data: { consumedAt: input.now },
      });
      if (consumed.count !== 1) return false;
      const activated = await transaction.user.updateMany({
        where: { id: user.id, status: 'PENDING_VERIFICATION', emailVerifiedAt: null },
        data: { status: 'ACTIVE', emailVerifiedAt: input.now },
      });
      if (activated.count !== 1) throw new VerificationRaceError();
      return true;
      });
    } catch (error) {
      if (error instanceof VerificationRaceError) return false;
      throw error;
    }
  }

  async findPendingChallengeId(email: string): Promise<string | null> {
    const challenge = await this.getClient().emailVerificationChallenge.findFirst({
      where: { user: { email: { equals: email, mode: 'insensitive' }, status: 'PENDING_VERIFICATION' } },
      select: { id: true },
    });
    return challenge?.id ?? null;
  }

  async resendVerification(input: Parameters<RegistrationRepository['resendVerification']>[0]): Promise<void> {
    const prisma = this.getClient();
    const result = await prisma.$transaction(async (transaction): Promise<'QUEUED' | 'NO_PENDING' | 'COOLDOWN'> => {
      const user = await transaction.user.findFirst({
        where: { email: { equals: input.email, mode: 'insensitive' }, status: 'PENDING_VERIFICATION' },
        include: { emailVerificationChallenge: true },
      });
      const challenge = user?.emailVerificationChallenge;
      if (!user || !challenge) return 'NO_PENDING';
      const eligible = await transaction.emailVerificationChallenge.updateMany({
        where: {
          id: challenge.id,
          lastSentAt: { lte: new Date(input.now.getTime() - VERIFICATION_RESEND_COOLDOWN_MS) },
        },
        data: {
          codeHash: input.codeHash,
          expiresAt: input.expiresAt,
          attempts: 0,
          lastSentAt: input.now,
          consumedAt: null,
        },
      });
      if (eligible.count !== 1) return 'COOLDOWN';
      await transaction.emailOutbox.updateMany({
        where: { challengeId: challenge.id, status: 'PENDING' },
        data: { status: 'FAILED', lastErrorCode: 'SUPERSEDED' },
      });
      await transaction.emailOutbox.create({
        data: {
          kind: 'EMAIL_VERIFICATION',
          recipient: user.email,
          encryptedData: input.encryptedEmail,
          idempotencyKey: input.outboxIdempotencyKey,
          challengeId: challenge.id,
          createdAt: input.now,
        },
      });
      return 'QUEUED';
    });
    if (result === 'QUEUED') {
      logSafeDiagnostic('Verification resend was enqueued', 'AUTH_RESEND_OUTBOX_ENQUEUED', {
        correlationId: input.challengeId,
      });
    } else {
      logSafeDiagnostic(
        result === 'COOLDOWN' ? 'Verification resend was suppressed by cooldown' : 'No pending verification challenge for resend',
        result === 'COOLDOWN' ? 'AUTH_RESEND_COOLDOWN_ACTIVE' : 'AUTH_RESEND_NO_PENDING_CHALLENGE',
        { correlationId: input.challengeId },
      );
    }
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

function sameHash(first: string, second: string): boolean {
  const left = Buffer.from(first, 'hex');
  const right = Buffer.from(second, 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
}

class VerificationRaceError extends Error {}
