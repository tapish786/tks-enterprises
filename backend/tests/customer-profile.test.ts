import assert from 'node:assert/strict';
import argon2 from 'argon2';
import { createServer, type Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import type { AuthRepository, AuthSessionRecord, AuthUserRecord, NewAuthSession } from '../src/modules/auth/auth.types.js';
import { createCsrfToken, createSessionToken, hashSessionToken, serializeSessionCookie, SESSION_LIFETIME_MS } from '../src/modules/auth/auth.crypto.js';
import { createApp } from '../src/app.js';
import type { CustomerProfile, CustomerProfileRepository } from '../src/modules/auth/customer-profile.service.js';
import { PrismaCustomerProfileRepository } from '../src/modules/auth/customer-profile.repository.js';
import { CustomerProfileService } from '../src/modules/auth/customer-profile.service.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';

const csrfSecret = 'customer-profile-test-csrf-secret-with-32-bytes';
const user: AuthUserRecord = {
  id: 'customer-user-id',
  email: 'customer@example.test',
  displayName: 'Customer Name',
  passwordHash: '$argon2id$must-not-be-returned',
  status: 'ACTIVE',
  roleCode: 'CUSTOMER',
  permissions: [],
};

class TestAuthRepository implements AuthRepository {
  readonly now = new Date();
  readonly expiresAt = new Date(this.now.getTime() + SESSION_LIFETIME_MS);
  readonly sessionToken = createSessionToken();
  readonly session: AuthSessionRecord = {
    id: 'profile-session-id',
    userId: user.id,
    tokenHash: hashSessionToken(this.sessionToken),
    expiresAt: this.expiresAt,
    revokedAt: null,
    user,
  };

  async findUserByEmail(): Promise<AuthUserRecord | null> { return user; }
  async createSession(_session: NewAuthSession): Promise<{ id: string }> { return { id: this.session.id }; }
  async findActiveSession(tokenHash: string, now: Date): Promise<AuthSessionRecord | null> {
    return tokenHash === this.session.tokenHash && this.session.expiresAt > now && this.session.user.status === 'ACTIVE'
      ? this.session
      : null;
  }
  async revokeSession(): Promise<void> { this.session.revokedAt = new Date(); }
}

class TestProfileRepository implements CustomerProfileRepository {
  passwordHash: string | null = user.passwordHash;
  profile: CustomerProfile = {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    emailVerifiedAt: new Date('2026-12-01T10:00:00Z'),
    createdAt: new Date('2026-12-01T09:00:00Z'),
    lastLoginAt: new Date('2026-12-02T09:00:00Z'),
    phone: null,
    companyName: null,
    deletionRequest: null,
  };
  readonly accessedUserIds: string[] = [];
  updates = 0;

  async findByUserId(userId: string): Promise<CustomerProfile | null> {
    this.accessedUserIds.push(userId);
    return userId === this.profile.id ? { ...this.profile } : null;
  }
  async updateDisplayName(userId: string, displayName: string): Promise<CustomerProfile | null> {
    this.updates += 1;
    if (userId !== this.profile.id) return null;
    this.profile = { ...this.profile, displayName };
    return { ...this.profile };
  }
  async updateProfile(userId: string, input: { displayName: string; phone?: string | null; companyName?: string | null }): Promise<CustomerProfile | null> {
    this.updates += 1;
    if (userId !== this.profile.id) return null;
    this.profile = {
      ...this.profile,
      displayName: input.displayName,
      ...(input.phone === undefined ? {} : { phone: input.phone }),
      ...(input.companyName === undefined ? {} : { companyName: input.companyName }),
    };
    return { ...this.profile };
  }
  async findPasswordHash(): Promise<string | null> { return this.passwordHash; }
  async updatePasswordAndRevokeSessions(_userId: string, _currentHash: string, _newHash: string, _now: Date): Promise<void> { this.authRevoked = true; }
  async requestDeletion(_userId: string, now: Date) {
    this.profile = { ...this.profile, deletionRequest: { status: 'PENDING', requestedAt: now } };
    return this.profile.deletionRequest!;
  }
  authRevoked = false;
}

async function startProfileServer(authRepository: TestAuthRepository, profileRepository: TestProfileRepository) {
  const app = createApp({
    authRepository,
    customerProfileRepository: profileRepository,
    authServiceOptions: { csrfSecret },
  });
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

describe('customer profile API', () => {
  let authRepository: TestAuthRepository;
  let profileRepository: TestProfileRepository;
  let server: Server;
  let baseUrl: string;

  before(async () => {
    authRepository = new TestAuthRepository();
    profileRepository = new TestProfileRepository();
    profileRepository.passwordHash = await argon2.hash('current profile password', { type: argon2.argon2id });
    const started = await startProfileServer(authRepository, profileRepository);
    server = started.server;
    baseUrl = started.baseUrl;
  });

  after(async () => closeServer(server));

  const cookie = () => serializeSessionCookie(authRepository.sessionToken, false);

  it('returns only the authenticated customer profile and never security fields', async () => {
    const response = await fetch(`${baseUrl}/api/v1/customer/profile`, { headers: { Cookie: cookie() } });
    assert.equal(response.status, 200);
    const body = await response.json() as { success: boolean; data: { profile: Record<string, unknown> } };
    assert.equal(body.success, true);
    assert.equal(body.data.profile.id, user.id);
    assert.equal(body.data.profile.email, user.email);
    assert.equal(body.data.profile.displayName, user.displayName);
    assert.equal(body.data.profile.emailVerifiedAt, '2026-12-01T10:00:00.000Z');
    assert.equal(body.data.profile.phone, null);
    assert.equal(body.data.profile.lastLoginAt, '2026-12-02T09:00:00.000Z');
    assert.equal(body.data.profile.deletionRequest, null);
    for (const forbidden of ['passwordHash', 'tokenHash', 'permissions', 'roleCode', 'status']) {
      assert.equal(forbidden in body.data.profile, false);
    }
    assert.deepEqual(profileRepository.accessedUserIds, [user.id]);
  });

  it('allows only permitted profile fields and requires CSRF for changes', async () => {
    const denied = await fetch(`${baseUrl}/api/v1/customer/profile`, {
      method: 'PATCH',
      headers: { Cookie: cookie(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'Changed Name' }),
    });
    assert.equal(denied.status, 403);
    assert.equal(profileRepository.updates, 0);

    const invalid = await fetch(`${baseUrl}/api/v1/customer/profile`, {
      method: 'PATCH',
      headers: {
        Cookie: cookie(),
        'Content-Type': 'application/json',
        'X-CSRF-Token': createCsrfToken(authRepository.session.id, authRepository.expiresAt, authRepository.sessionToken, csrfSecret),
      },
      body: JSON.stringify({ displayName: 'Changed Name', roleCode: 'ADMIN' }),
    });
    assert.equal(invalid.status, 400);
    assert.equal(profileRepository.updates, 0);

    const response = await fetch(`${baseUrl}/api/v1/customer/profile`, {
      method: 'PATCH',
      headers: {
        Cookie: cookie(),
        'Content-Type': 'application/json',
        'X-CSRF-Token': createCsrfToken(authRepository.session.id, authRepository.expiresAt, authRepository.sessionToken, csrfSecret),
      },
      body: JSON.stringify({ displayName: '  Updated Customer  ' }),
    });
    assert.equal(response.status, 200);
    const body = await response.json() as { data: { profile: CustomerProfile } };
    assert.equal(body.data.profile.displayName, 'Updated Customer');
    assert.equal(profileRepository.updates, 1);
  });

  it('updates phone and company through the authenticated profile, without accepting a browser user id', async () => {
    const response = await fetch(`${baseUrl}/api/v1/customer/profile`, {
      method: 'PATCH',
      headers: {
        Cookie: cookie(), 'Content-Type': 'application/json',
        'X-CSRF-Token': createCsrfToken(authRepository.session.id, authRepository.expiresAt, authRepository.sessionToken, csrfSecret),
      },
      body: JSON.stringify({ displayName: 'Updated Customer', phone: '  +1 555 0100  ', companyName: '  TKS  ', userId: 'another-user' }),
    });
    assert.equal(response.status, 400);
    assert.equal(profileRepository.profile.phone, null);

    const valid = await fetch(`${baseUrl}/api/v1/customer/profile`, {
      method: 'PATCH',
      headers: {
        Cookie: cookie(), 'Content-Type': 'application/json',
        'X-CSRF-Token': createCsrfToken(authRepository.session.id, authRepository.expiresAt, authRepository.sessionToken, csrfSecret),
      },
      body: JSON.stringify({ displayName: 'Updated Customer', phone: '  +1 555 0100  ', companyName: '  TKS  ' }),
    });
    assert.equal(valid.status, 200);
    const body = await valid.json() as { data: { profile: CustomerProfile } };
    assert.equal(body.data.profile.phone, '+1 555 0100');
    assert.equal(body.data.profile.companyName, 'TKS');
  });

  it('does not accept a target user id and returns no profile for unauthenticated requests', async () => {
    const denied = await fetch(`${baseUrl}/api/v1/customer/profile/another-customer`, { headers: { Cookie: cookie() } });
    assert.equal(denied.status, 404);
    const anonymous = await fetch(`${baseUrl}/api/v1/customer/profile`);
    assert.equal(anonymous.status, 401);
  });

  it('denies employee profiles and rejects sessions for suspended or unverified accounts', async () => {
    const originalRole = authRepository.session.user.roleCode;
    const originalStatus = authRepository.session.user.status;
    try {
      profileRepository.accessedUserIds.length = 0;
      authRepository.session.user.roleCode = 'DEVELOPER';
      const employee = await fetch(`${baseUrl}/api/v1/customer/profile`, { headers: { Cookie: cookie() } });
      assert.equal(employee.status, 403);
      assert.equal(profileRepository.accessedUserIds.length, 0);

      authRepository.session.user.roleCode = 'CUSTOMER';
      authRepository.session.user.status = 'SUSPENDED';
      const suspended = await fetch(`${baseUrl}/api/v1/customer/profile`, { headers: { Cookie: cookie() } });
      assert.equal(suspended.status, 401);

      authRepository.session.user.status = 'PENDING_VERIFICATION';
      const unverified = await fetch(`${baseUrl}/api/v1/customer/profile`, { headers: { Cookie: cookie() } });
      assert.equal(unverified.status, 401);
    } finally {
      authRepository.session.user.roleCode = originalRole;
      authRepository.session.user.status = originalStatus;
    }
  });

  it('requires current-password confirmation and CSRF for deletion requests and password changes', async () => {
    const csrf = createCsrfToken(authRepository.session.id, authRepository.expiresAt, authRepository.sessionToken, csrfSecret);
    const noCsrf = await fetch(`${baseUrl}/api/v1/customer/deletion-request`, {
      method: 'POST', headers: { Cookie: cookie(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: 'current profile password', confirmation: 'DELETE' }),
    });
    assert.equal(noCsrf.status, 403);

    const badPassword = await fetch(`${baseUrl}/api/v1/customer/deletion-request`, {
      method: 'POST', headers: { Cookie: cookie(), 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ currentPassword: 'wrong password', confirmation: 'DELETE' }),
    });
    assert.equal(badPassword.status, 400);

    const deletion = await fetch(`${baseUrl}/api/v1/customer/deletion-request`, {
      method: 'POST', headers: { Cookie: cookie(), 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ currentPassword: 'current profile password', confirmation: 'DELETE' }),
    });
    assert.equal(deletion.status, 202);
    assert.equal(profileRepository.profile.deletionRequest?.status, 'PENDING');
    const stillActive = await fetch(`${baseUrl}/api/v1/customer/profile`, { headers: { Cookie: cookie() } });
    assert.equal(stillActive.status, 200);
    assert.equal(profileRepository.profile.id, user.id);

    const badCurrentPassword = await fetch(`${baseUrl}/api/v1/customer/password`, {
      method: 'POST', headers: { Cookie: cookie(), 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ currentPassword: 'wrong password', newPassword: 'a sufficiently long new password' }),
    });
    assert.equal(badCurrentPassword.status, 400);

    const changed = await fetch(`${baseUrl}/api/v1/customer/password`, {
      method: 'POST', headers: { Cookie: cookie(), 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ currentPassword: 'current profile password', newPassword: 'a sufficiently long new password' }),
    });
    assert.equal(changed.status, 200);
    assert.match(changed.headers.get('set-cookie') ?? '', /Max-Age=0/);
    assert.equal(profileRepository.authRevoked, true);
  });
});

describe('customer password and deletion safety', () => {
  it('verifies the current password before changing the Argon2 hash and revoking sessions', async () => {
    const repository = new TestProfileRepository();
    const calls: string[] = [];
    const service = new CustomerProfileService(repository, async (hash, password) => {
      calls.push(`verify:${hash}:${password}`);
      return password === 'current password';
    }, async (password) => {
      calls.push(`hash:${password}`);
      return 'new-argon2id-hash';
    });
    await assert.rejects(service.changePassword(user.id, 'wrong password', 'a new password with 12 chars'), /CURRENT_PASSWORD_INVALID/);
    assert.equal(repository.authRevoked, false);
    await service.changePassword(user.id, 'current password', 'a new password with 12 chars');
    assert.deepEqual(calls, [
      `verify:${user.passwordHash}:wrong password`,
      `verify:${user.passwordHash}:current password`,
      'hash:a new password with 12 chars',
    ]);
    assert.equal(repository.authRevoked, true);
  });

  it('requires a valid current password before creating a deletion request without deleting the account', async () => {
    const repository = new TestProfileRepository();
    const service = new CustomerProfileService(repository, async (_hash, password) => password === 'current password', async () => 'unused');
    await assert.rejects(service.requestDeletion(user.id, 'wrong password'), /CURRENT_PASSWORD_INVALID/);
    const request = await service.requestDeletion(user.id, 'current password');
    assert.equal(request.status, 'PENDING');
    assert.equal(repository.profile.displayName, user.displayName);
  });
});

describe('Prisma customer profile repository contract', () => {
  it('scopes reads and updates to active CUSTOMER records and changes only displayName', async () => {
    const calls: Array<{ operation: string; args: any }> = [];
    const prisma = {
      user: {
        async findFirst(args: any) {
          calls.push({ operation: 'findFirst', args });
          return {
            id: user.id,
            email: user.email,
            displayName: 'Updated Customer',
            emailVerifiedAt: new Date('2026-12-01T10:00:00Z'),
            createdAt: new Date('2026-12-01T09:00:00Z'),
            lastLoginAt: new Date('2026-12-02T09:00:00Z'),
            phone: null,
            companyName: null,
            deletionRequest: null,
          };
        },
        async updateMany(args: any) {
          calls.push({ operation: 'updateMany', args });
          return { count: 1 };
        },
      },
    } as unknown as PrismaClient;
    const repository = new PrismaCustomerProfileRepository(() => prisma);

    const profile = await repository.updateDisplayName(user.id, 'Updated Customer');
    assert.equal(profile?.displayName, 'Updated Customer');
    assert.deepEqual(calls[0], {
      operation: 'updateMany',
      args: {
        where: { id: user.id, role: { code: 'CUSTOMER' }, status: 'ACTIVE' },
        data: { displayName: 'Updated Customer' },
      },
    });
    assert.deepEqual(calls[1].args.where, { id: user.id, role: { code: 'CUSTOMER' }, status: 'ACTIVE' });
    assert.deepEqual(Object.keys(calls[1].args.select).sort(), ['companyName', 'createdAt', 'deletionRequest', 'displayName', 'email', 'emailVerifiedAt', 'id', 'lastLoginAt', 'phone']);
  });

  it('updates a password only while the verified hash still matches, then revokes sessions in the same transaction', async () => {
    const calls: Array<{ operation: string; args: any }> = [];
    const transaction = {
      user: { async updateMany(args: any) { calls.push({ operation: 'updatePassword', args }); return { count: 1 }; } },
      authSession: { async updateMany(args: any) { calls.push({ operation: 'revokeSessions', args }); return { count: 2 }; } },
    };
    const prisma = { async $transaction(callback: (tx: any) => Promise<void>) { return callback(transaction); } } as unknown as PrismaClient;
    const repository = new PrismaCustomerProfileRepository(() => prisma);
    const now = new Date('2026-12-10T00:00:00Z');
    await repository.updatePasswordAndRevokeSessions(user.id, 'old-argon2-hash', 'new-argon2-hash', now);
    assert.deepEqual(calls, [
      {
        operation: 'updatePassword',
        args: {
          where: { id: user.id, role: { code: 'CUSTOMER' }, status: 'ACTIVE', passwordHash: 'old-argon2-hash' },
          data: { passwordHash: 'new-argon2-hash' },
        },
      },
      { operation: 'revokeSessions', args: { where: { userId: user.id, revokedAt: null }, data: { revokedAt: now } } },
    ]);
  });

  it('does not revoke sessions if the verified password hash changed before commit', async () => {
    const calls: string[] = [];
    const transaction = {
      user: { async updateMany() { calls.push('updatePassword'); return { count: 0 }; } },
      authSession: { async updateMany() { calls.push('revokeSessions'); return { count: 0 }; } },
    };
    const prisma = { async $transaction(callback: (tx: any) => Promise<void>) { return callback(transaction); } } as unknown as PrismaClient;
    const repository = new PrismaCustomerProfileRepository(() => prisma);
    await assert.rejects(repository.updatePasswordAndRevokeSessions(user.id, 'stale-hash', 'new-hash', new Date()), /CURRENT_PASSWORD_INVALID/);
    assert.deepEqual(calls, ['updatePassword']);
  });
});
