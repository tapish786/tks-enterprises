import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import argon2 from 'argon2';
import type { Request, Response } from 'express';
import { createApp } from '../src/app.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import {
  createCsrfToken,
  createSessionToken,
  hashSessionToken,
  readSessionCookie,
  serializeClearedSessionCookie,
  serializeSessionCookie,
  SESSION_LIFETIME_MS,
  verifyCsrfToken,
} from '../src/modules/auth/auth.crypto.js';
import { requirePermissions } from '../src/modules/auth/auth.middleware.js';
import { PrismaAuthRepository } from '../src/modules/auth/auth.repository.js';
import { AuthError, AuthService } from '../src/modules/auth/auth.service.js';
import type {
  AuthRepository,
  AuthSessionRecord,
  AuthUserRecord,
  NewAuthSession,
} from '../src/modules/auth/auth.types.js';

const csrfSecret = 'tks-test-only-csrf-secret-with-32-bytes';
const password = 'Correct horse battery staple!';
const user: AuthUserRecord = {
  id: 'user-1',
  email: 'team@example.com',
  displayName: 'TKS Team Member',
  passwordHash: null,
  status: 'ACTIVE',
  roleCode: 'MANAGER',
  permissions: ['projects.read', 'teams.view'],
};

class MemoryAuthRepository implements AuthRepository {
  readonly sessions = new Map<string, AuthSessionRecord>();
  constructor(readonly loginUser: AuthUserRecord | null) {}

  async findUserByEmail(email: string): Promise<AuthUserRecord | null> {
    return email === this.loginUser?.email ? this.loginUser : null;
  }

  async createSession(session: NewAuthSession): Promise<{ id: string }> {
    const id = `session-${this.sessions.size + 1}`;
    const record: AuthSessionRecord = {
      id,
      userId: session.userId,
      tokenHash: session.tokenHash,
      expiresAt: session.expiresAt,
      revokedAt: null,
      user: this.loginUser!,
    };
    this.sessions.set(session.tokenHash, record);
    return { id };
  }

  async findActiveSession(tokenHash: string, now: Date): Promise<AuthSessionRecord | null> {
    const session = this.sessions.get(tokenHash);
    if (!session || session.revokedAt || session.expiresAt <= now || session.user.status !== 'ACTIVE') return null;
    return session;
  }

  async revokeSession(tokenHash: string, now: Date): Promise<void> {
    const session = this.sessions.get(tokenHash);
    if (session && !session.revokedAt) session.revokedAt = now;
  }
}

async function startTestServer(repository: AuthRepository) {
  const app = createApp({
    authRepository: repository,
    authServiceOptions: {
      csrfSecret,
    },
  });
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
}

async function login(baseUrl: string, email = user.email, candidate = password) {
  return fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { Origin: 'http://localhost:3000', 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: candidate }),
  });
}

describe('authentication crypto', () => {
  it('uses an opaque 256-bit token and stores only its SHA-256 digest', () => {
    const token = createSessionToken();
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(hashSessionToken(token).length, 64);
    assert.notEqual(hashSessionToken(token), token);
    assert.equal(SESSION_LIFETIME_MS, 7 * 24 * 60 * 60 * 1000);
  });

  it('signs CSRF tokens for one session and its absolute expiry', () => {
    const expiry = new Date('2027-01-08T00:00:00.000Z');
    const token = createCsrfToken('session-a', expiry, 'opaque-session-token', csrfSecret);
    assert.equal(verifyCsrfToken(token, 'session-a', expiry, 'opaque-session-token', csrfSecret), true);
    assert.equal(verifyCsrfToken(token, 'session-b', expiry, 'opaque-session-token', csrfSecret), false);
    assert.equal(verifyCsrfToken(token, 'session-a', expiry, 'different-token', csrfSecret), false);
    assert.equal(verifyCsrfToken(token, 'session-a', expiry, 'opaque-session-token', 'short'), false);
    assert.equal(
      verifyCsrfToken(token, 'session-a', expiry, 'opaque-session-token', csrfSecret, expiry),
      false,
    );
  });

  it('uses production host-only cookie attributes and accepts only an opaque token', () => {
    const token = createSessionToken();
    const cookie = serializeSessionCookie(token, true);
    assert.match(cookie, /^__Host-tks_session=/);
    assert.match(cookie, /; Path=\//);
    assert.match(cookie, /; HttpOnly/);
    assert.match(cookie, /; Secure/);
    assert.match(cookie, /; SameSite=Lax/);
    assert.doesNotMatch(cookie, /Domain=/i);
    assert.equal(readSessionCookie(`${cookie}; other=value`, true), token);
    assert.match(serializeClearedSessionCookie(true), /Max-Age=0/);
  });
});

describe('auth API', () => {
  let server: Server;
  let baseUrl: string;
  let repository: MemoryAuthRepository;

  before(async () => {
    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 4096,
      timeCost: 1,
      parallelism: 1,
    });
    repository = new MemoryAuthRepository({ ...user, passwordHash });
    const running = await startTestServer(repository);
    server = running.server;
    baseUrl = running.baseUrl;
  });

  it('serves the health endpoint promptly without requiring database access', async () => {
    const startedAt = performance.now();
    const response = await fetch(`${baseUrl}/api/v1/health`);
    const elapsedMs = performance.now() - startedAt;

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { success: true, data: { status: 'ok' } });
    assert.ok(elapsedMs < 1_000, `health endpoint took ${elapsedMs.toFixed(0)}ms`);
  });

  after(async () => {
    await closeServer(server);
  });

  it('logs in, issues a secure session cookie, and returns the agreed envelope', async () => {
    const response = await login(baseUrl, ' TEAM@example.com ');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('access-control-allow-origin'), 'http://localhost:3000');
    assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const setCookie = response.headers.get('set-cookie');
    assert.ok(setCookie);
    assert.match(setCookie, /^tks_session=/);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    const token = readSessionCookie(setCookie, false);
    assert.ok(token);
    const payload = (await response.json()) as {
      success: boolean;
      data: { user: AuthUserRecord; csrfToken: string };
    };
    assert.equal(payload.success, true);
    assert.equal(payload.data.user.email, user.email);
    assert.equal(payload.data.user.roleCode, user.roleCode);
    assert.deepEqual(payload.data.user.permissions, ['projects.read', 'teams.view']);
    assert.equal('passwordHash' in payload.data.user, false);
    assert.ok(payload.data.csrfToken);
    assert.equal(repository.sessions.size, 1);
    assert.equal(repository.sessions.has(token), false);
    assert.equal(repository.sessions.has(hashSessionToken(token)), true);
  });

  it('returns the current user and a session-bound CSRF token, then requires that token to log out', async () => {
    const loginResponse = await login(baseUrl);
    const cookie = loginResponse.headers.get('set-cookie');
    assert.ok(cookie);
    const token = readSessionCookie(cookie, false);
    assert.ok(token);
    const loginPayload = (await loginResponse.json()) as { data: { csrfToken: string } };

    const meResponse = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Origin: 'http://localhost:3000', Cookie: `tks_session=${token}` },
    });
    assert.equal(meResponse.status, 200);
    const mePayload = (await meResponse.json()) as { data: { csrfToken: string; user: AuthUserRecord } };
    assert.equal(mePayload.data.user.id, user.id);
    assert.equal(mePayload.data.csrfToken, loginPayload.data.csrfToken);

    const blockedLogout = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { Origin: 'http://localhost:3000', Cookie: `tks_session=${token}` },
    });
    assert.equal(blockedLogout.status, 403);

    const logout = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:3000',
        Cookie: `tks_session=${token}`,
        'X-CSRF-Token': loginPayload.data.csrfToken,
      },
    });
    assert.equal(logout.status, 200);
    assert.match(logout.headers.get('set-cookie') ?? '', /Max-Age=0/);
    const afterLogout = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Origin: 'http://localhost:3000', Cookie: `tks_session=${token}` },
    });
    assert.equal(afterLogout.status, 401);
  });

  it('rejects bad credentials with a generic message and rejects unapproved origins', async () => {
    const invalid = await login(baseUrl, user.email, 'wrong password');
    assert.equal(invalid.status, 401);
    assert.deepEqual(await invalid.json(), {
      success: false,
      error: { message: 'Invalid email or password' },
    });

    const unknownUser = await login(baseUrl, 'unknown@example.com', 'wrong password');
    assert.equal(unknownUser.status, 401);
    assert.deepEqual(await unknownUser.json(), {
      success: false,
      error: { message: 'Invalid email or password' },
    });

    const untrusted = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { Origin: 'https://attacker.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: user.email, password }),
    });
    assert.equal(untrusted.status, 403);
  });

  it('rejects an expired database session and clears its cookie', async () => {
    const loginResponse = await login(baseUrl);
    const cookie = loginResponse.headers.get('set-cookie');
    assert.ok(cookie);
    const token = readSessionCookie(cookie, false);
    assert.ok(token);
    const session = repository.sessions.get(hashSessionToken(token));
    assert.ok(session);
    session.expiresAt = new Date(Date.now() - 1000);

    const response = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Origin: 'http://localhost:3000', Cookie: `tks_session=${token}` },
    });
    assert.equal(response.status, 401);
    assert.match(response.headers.get('set-cookie') ?? '', /Max-Age=0/);
  });

  it('applies the configured CSRF header to the CORS preflight', async () => {
    const response = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:3000',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type,x-csrf-token',
      },
    });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
    assert.match(response.headers.get('access-control-allow-headers') ?? '', /x-csrf-token/i);
  });

  it('allows the public contact idempotency header through CORS preflight', async () => {
    const response = await fetch(`${baseUrl}/api/v1/contact`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:3000',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type,idempotency-key',
      },
    });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
    assert.match(response.headers.get('access-control-allow-headers') ?? '', /idempotency-key/i);
  });
});

describe('permission middleware', () => {
  it('requires every requested permission and rejects missing permissions', async () => {
    const allowed = await runPermissionCheck(['projects.read', 'teams.view'], 'projects.read', 'teams.view');
    const denied = await runPermissionCheck(['projects.read'], 'projects.read', 'finance.view');
    assert.equal(allowed, undefined);
    assert.equal(denied?.status, 403);
  });
});

describe('sign-in account state and persistence', () => {
  it('rejects pending, suspended, and disabled users without creating sessions', async () => {
    for (const status of ['PENDING_VERIFICATION', 'SUSPENDED', 'DISABLED']) {
      let sessionsCreated = 0;
      const repository: AuthRepository = {
        async findUserByEmail() {
          return { ...user, status, passwordHash: '$argon2id$test-hash' };
        },
        async createSession() {
          sessionsCreated += 1;
          return { id: 'session-1' };
        },
        async findActiveSession() { return null; },
        async revokeSession() {},
      };
      const service = new AuthService(repository, {
        csrfSecret,
        passwordVerifier: async () => true,
      });

      await assert.rejects(service.login(user.email, password), (error) => {
        assert.ok(error instanceof AuthError);
        assert.equal(error.status, 401);
        assert.equal(error.message, 'Invalid email or password');
        return true;
      });
      assert.equal(sessionsCreated, 0);
    }
  });

  it('creates the session and updates lastLoginAt in the same Prisma transaction', async () => {
    const now = new Date('2026-12-02T12:00:00.000Z');
    const operations: string[] = [];
    const prisma = {
      async $transaction<T>(callback: (transaction: any) => Promise<T>) {
        return callback({
          authSession: { async create(args: any) {
            operations.push('session');
            assert.equal(args.data.userId, 'user-1');
            assert.equal(args.data.tokenHash, 'a'.repeat(64));
            assert.equal(args.data.expiresAt.getTime(), now.getTime() + SESSION_LIFETIME_MS);
            return { id: 'session-1' };
          } },
          user: { async update(args: any) {
            operations.push('last-login');
            assert.deepEqual(args, { where: { id: 'user-1' }, data: { lastLoginAt: now } });
          } },
        });
      },
    } as unknown as PrismaClient;
    const repository = new PrismaAuthRepository(() => prisma);

    const created = await repository.createSession({
      userId: 'user-1',
      tokenHash: 'a'.repeat(64),
      expiresAt: new Date(now.getTime() + SESSION_LIFETIME_MS),
      createdAt: now,
    });
    assert.deepEqual(created, { id: 'session-1' });
    assert.deepEqual(operations, ['session', 'last-login']);
  });
});

async function runPermissionCheck(userPermissions: string[], ...required: string[]) {
  let receivedError: { status?: number } | undefined;
  const middleware = requirePermissions(...required);
  await new Promise<void>((resolve) => {
    middleware(
      { auth: { session: { user: { permissions: userPermissions } } } } as unknown as Request,
      {} as Response,
      (error?: unknown) => {
        if (error && typeof error === 'object' && 'status' in error) receivedError = error as { status: number };
        resolve();
      },
    );
  });
  return receivedError;
}
