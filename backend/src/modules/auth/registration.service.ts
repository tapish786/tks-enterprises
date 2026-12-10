import argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import { logSafeDiagnostic } from '../../diagnostics.js';
import { encryptOutboxMessage } from '../email/email.crypto.js';
import {
  createVerificationCode,
  hashVerificationCode,
  newChallengeId,
  VERIFICATION_TTL_MS,
} from './registration.crypto.js';

export interface RegistrationRepository {
  createPendingCustomer(input: {
    displayName: string;
    email: string;
    passwordHash: string;
    challengeId: string;
    codeHash: string;
    expiresAt: Date;
    now: Date;
    outboxIdempotencyKey: string;
    encryptedEmail: string;
  }): Promise<void>;
  verifyEmail(input: { email: string; code: string; now: Date }): Promise<boolean>;
  findPendingChallengeId(email: string): Promise<string | null>;
  resendVerification(input: {
    email: string;
    challengeId: string;
    codeHash: string;
    expiresAt: Date;
    now: Date;
    outboxIdempotencyKey: string;
    encryptedEmail: string;
  }): Promise<void>;
}

const GENERIC_REGISTRATION_MESSAGE = 'If this address can be registered, you will receive a verification code shortly.';
const GENERIC_VERIFICATION_MESSAGE = 'The verification code is invalid or expired.';

export class RegistrationVerificationError extends Error {
  readonly status = 400;

  constructor() {
    super(GENERIC_VERIFICATION_MESSAGE);
    this.name = 'RegistrationVerificationError';
  }
}

export class RegistrationService {
  constructor(
    private readonly repository: RegistrationRepository,
    private readonly passwordHasher: (password: string) => Promise<string> = (password) =>
      argon2.hash(password, { type: argon2.argon2id }),
  ) {}

  async register(input: { displayName: string; email: string; password: string }, now = new Date()) {
    const passwordHash = await this.passwordHasher(input.password);
    const challengeId = newChallengeId();
    const code = createVerificationCode();
    const expiresAt = new Date(now.getTime() + VERIFICATION_TTL_MS);
    const encryptedEmail = encryptOutboxMessage({
      to: input.email,
      subject: 'Verify your TKS Enterprises account',
      text: `Your TKS Enterprises verification code is ${code}. It expires in 10 minutes. If you did not request an account, ignore this email.`,
    });
    await this.repository.createPendingCustomer({
      ...input,
      passwordHash,
      challengeId,
      codeHash: hashVerificationCode(challengeId, code),
      expiresAt,
      now,
      outboxIdempotencyKey: `verification:${challengeId}:${randomUUID()}`,
      encryptedEmail,
    });
    return { message: GENERIC_REGISTRATION_MESSAGE };
  }

  async verify(input: { email: string; code: string }, now = new Date()) {
    const verified = await this.repository.verifyEmail({ ...input, now });
    if (!verified) throw new RegistrationVerificationError();
    return { message: 'Email verified. You can now sign in.' };
  }

  async resend(email: string, now = new Date()) {
    const challengeId = await this.repository.findPendingChallengeId(email);
    if (!challengeId) {
      logSafeDiagnostic('No pending verification challenge for resend', 'AUTH_RESEND_NO_PENDING_CHALLENGE');
      return { message: GENERIC_REGISTRATION_MESSAGE };
    }
    const code = createVerificationCode();
    const encryptedEmail = encryptOutboxMessage({
      to: email,
      subject: 'Your TKS Enterprises verification code',
      text: `Your TKS Enterprises verification code is ${code}. It expires in 10 minutes. If you did not request an account, ignore this email.`,
    });
    await this.repository.resendVerification({
      email,
      challengeId,
      codeHash: hashVerificationCode(challengeId, code),
      expiresAt: new Date(now.getTime() + VERIFICATION_TTL_MS),
      now,
      outboxIdempotencyKey: `verification:${challengeId}:${randomUUID()}`,
      encryptedEmail,
    });
    return { message: GENERIC_REGISTRATION_MESSAGE };
  }
}
