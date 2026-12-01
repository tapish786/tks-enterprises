import { createHmac, randomInt, randomUUID } from 'node:crypto';

export const VERIFICATION_TTL_MS = 10 * 60 * 1000;
export const VERIFICATION_RESEND_COOLDOWN_MS = 60 * 1000;
export const VERIFICATION_MAX_ATTEMPTS = 5;

function verificationSecret(): string {
  const secret = process.env.OTP_HMAC_SECRET;
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('OTP_HMAC_SECRET must be configured with at least 32 bytes.');
  }
  return secret;
}

export function createVerificationCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export function hashVerificationCode(challengeId: string, code: string): string {
  return createHmac('sha256', verificationSecret()).update(`${challengeId}:${code}`, 'utf8').digest('hex');
}

export function newChallengeId(): string {
  return randomUUID();
}
