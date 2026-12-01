import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

export function requireCsrfSecret(secret = process.env.CSRF_SECRET): string {
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('CSRF_SECRET must be configured with at least 32 bytes.');
  }
  return secret;
}

export function createSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function csrfPayload(sessionId: string, expiresAt: Date): string {
  return Buffer.from(JSON.stringify({ sid: sessionId, exp: expiresAt.getTime() })).toString('base64url');
}

function csrfSignature(payload: string, sessionToken: string, secret: string): Buffer {
  return createHmac('sha256', secret).update(`${payload}.${sessionToken}`, 'utf8').digest();
}

export function createCsrfToken(
  sessionId: string,
  expiresAt: Date,
  sessionToken: string,
  secret: string,
): string {
  requireCsrfSecret(secret);

  const payload = csrfPayload(sessionId, expiresAt);
  return `${payload}.${csrfSignature(payload, sessionToken, secret).toString('base64url')}`;
}

export function verifyCsrfToken(
  token: string,
  sessionId: string,
  expiresAt: Date,
  sessionToken: string,
  secret: string,
  now = new Date(),
): boolean {
  if (token.length > 512 || expiresAt.getTime() <= now.getTime() || Buffer.byteLength(secret, 'utf8') < 32) {
    return false;
  }

  const [providedPayload, providedSignature, extra] = token.split('.');
  if (!providedPayload || !providedSignature || extra !== undefined) return false;

  const expectedPayload = csrfPayload(sessionId, expiresAt);
  const expectedSignature = csrfSignature(expectedPayload, sessionToken, secret);
  let actualSignature: Buffer;

  try {
    actualSignature = Buffer.from(providedSignature, 'base64url');
  } catch {
    return false;
  }

  return (
    providedPayload === expectedPayload &&
    actualSignature.length === expectedSignature.length &&
    timingSafeEqual(actualSignature, expectedSignature)
  );
}

export function sessionCookieName(isProduction = process.env.NODE_ENV === 'production'): string {
  return isProduction ? '__Host-tks_session' : 'tks_session';
}

export function serializeSessionCookie(token: string, isProduction = process.env.NODE_ENV === 'production'): string {
  const attributes = [
    `${sessionCookieName(isProduction)}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_LIFETIME_MS / 1000)}`,
  ];
  if (isProduction) attributes.push('Secure');
  return attributes.join('; ');
}

export function serializeClearedSessionCookie(isProduction = process.env.NODE_ENV === 'production'): string {
  const attributes = [
    `${sessionCookieName(isProduction)}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isProduction) attributes.push('Secure');
  return attributes.join('; ');
}

export function readSessionCookie(cookieHeader: string | undefined, isProduction = process.env.NODE_ENV === 'production'):
  string | null {
  if (!cookieHeader) return null;
  const name = sessionCookieName(isProduction);
  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    const value = part.slice(separator + 1).trim();
    return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
  }
  return null;
}
