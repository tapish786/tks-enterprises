import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { InvitationUnavailableError } from '../src/modules/auth/invitation.errors.js';
import { InvitationService } from '../src/modules/auth/invitation.service.js';
import { PrismaInvitationRepository } from '../src/modules/auth/invitation.repository.js';
import type { AcceptedInvitationResult } from '../src/modules/auth/auth.types.js';
import { OwnerAlreadyProvisionedError } from '../src/modules/auth/owner-bootstrap.errors.js';
import { OwnerBootstrapService } from '../src/modules/auth/owner-bootstrap.service.js';
import { assertCanAssignRole, assertPermissionGrantSubset } from '../src/modules/auth/role-admin.policy.js';
import { RoleAdminDeniedError } from '../src/modules/auth/role-admin.errors.js';

const csrfSecret = 'test-csrf-secret-with-at-least-thirty-two-bytes';
const validToken = 'A'.repeat(43);
const validUser = {
  id: 'user-1', email: 'person@example.com', displayName: 'Person', passwordHash: 'hash',
  status: 'ACTIVE', roleCode: 'MANAGER', permissions: ['projects.read'],
};
const validSession = {
  id: 'session-1', userId: 'user-1', tokenHash: 'b'.repeat(64), expiresAt: new Date(Date.now() + 100000),
  revokedAt: null, user: validUser,
};

describe('role administration policy', () => {
  it('prevents an ADMIN from assigning OWNER', () => {
    assert.throws(() => assertCanAssignRole({ status: 'ACTIVE', roleCode: 'ADMIN', permissions: ['users.roles.assign', 'users.roles.assign_owner'] }, 'OWNER'), RoleAdminDeniedError);
  });

  it('requires both management permission and grants within the actor permission set', () => {
    const actor = { status: 'ACTIVE', roleCode: 'OWNER', permissions: ['roles.system.manage', 'users.read'] };
    assert.doesNotThrow(() => assertPermissionGrantSubset(actor, { code: 'ADMIN', isSystem: true }, ['users.read']));
    assert.throws(() => assertPermissionGrantSubset(actor, { code: 'ADMIN', isSystem: true }, ['finance.pay']), RoleAdminDeniedError);
    assert.throws(() => assertPermissionGrantSubset({ ...actor, permissions: ['users.read'] }, { code: 'ADMIN', isSystem: true }, ['users.read']), RoleAdminDeniedError);
  });
});

describe('invitation acceptance', () => {
  it('rejects malformed tokens and invalid, expired, revoked, and consumed invitations', async () => {
    let calls = 0;
    let state: { status: string; expiresAt: Date; revokedAt: Date | null; acceptedAt: Date | null } | null = null;
    const service = new InvitationService({
      async acceptInvitation(input): Promise<AcceptedInvitationResult> {
        calls++;
        if (!state || state.status !== 'PENDING' || state.revokedAt || state.acceptedAt || state.expiresAt <= input.now) {
          throw new InvitationUnavailableError();
        }
        throw new Error('eligible fixture should not be reached');
      },
    }, { csrfSecret, passwordHasher: async () => 'argon-hash' });
    await assert.rejects(service.accept('bad-token', 'Long enough password'), /invalid, expired, or already used/i);
    const now = new Date();
    const unavailableInvitations = [
      null,
      { status: 'PENDING', expiresAt: new Date(now.getTime() - 1), revokedAt: null, acceptedAt: null },
      { status: 'REVOKED', expiresAt: new Date(now.getTime() + 60_000), revokedAt: now, acceptedAt: null },
      { status: 'ACCEPTED', expiresAt: new Date(now.getTime() + 60_000), revokedAt: null, acceptedAt: now },
    ];
    for (const invitation of unavailableInvitations) {
      state = invitation;
      await assert.rejects(service.accept(validToken, 'Long enough password'), /invalid, expired, or already used/i);
    }
    assert.equal(calls, 4);
  });

  it('allows only one concurrent acceptance and keeps session creation inside repository operation', async () => {
    let consumed = false;
    let transactionWrites = 0;
    const repository = {
      async acceptInvitation(): Promise<AcceptedInvitationResult> {
        if (consumed) throw new InvitationUnavailableError();
        consumed = true;
        transactionWrites++;
        return { user: validUser, session: validSession };
      },
    };
    const service = new InvitationService(repository, { csrfSecret, passwordHasher: async () => 'argon-hash' });
    const results = await Promise.allSettled([
      service.accept(validToken, 'Long enough password'),
      service.accept(validToken, 'Long enough password'),
    ]);
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
    assert.equal(results.filter((result) => result.status === 'rejected').length, 1);
    assert.equal(transactionWrites, 1);
  });

  it('rolls back invitation consumption and user activation when session insertion fails', async () => {
    const state = {
      invitationStatus: 'PENDING',
      acceptedAt: null as Date | null,
      userStatus: 'INVITED',
      passwordHash: null as string | null,
    };
    const invitation = {
      id: 'invite-1', userId: 'user-1', status: state.invitationStatus, acceptedAt: state.acceptedAt,
      revokedAt: null, expiresAt: new Date(Date.now() + 60_000),
      user: { ...validUser, status: state.userStatus, passwordHash: state.passwordHash,
        role: { code: 'MANAGER', permissions: [] } },
    };
    const tx = {
      invitation: {
        async findUnique() { return { ...invitation, status: state.invitationStatus, acceptedAt: state.acceptedAt,
          user: { ...invitation.user, status: state.userStatus, passwordHash: state.passwordHash } }; },
        async updateMany() { state.invitationStatus = 'ACCEPTED'; state.acceptedAt = new Date(); return { count: 1 }; },
      },
      user: {
        async updateMany(args: { data: { passwordHash: string } }) {
          state.userStatus = 'ACTIVE'; state.passwordHash = args.data.passwordHash; return { count: 1 };
        },
        async findUnique() { throw new Error('session insert failed'); },
      },
      authSession: {
        async create() { throw new Error('session insert failed'); },
      },
    };
    const client = {
      async $transaction<T>(operation: (transaction: typeof tx) => Promise<T>): Promise<T> {
        const snapshot = { ...state };
        try { return await operation(tx); }
        catch (error) { Object.assign(state, snapshot); throw error; }
      },
    };
    const repository = new PrismaInvitationRepository(() => client as never);
    await assert.rejects(repository.acceptInvitation({
      tokenHash: 'a'.repeat(64), passwordHash: 'argon-hash', sessionTokenHash: 'b'.repeat(64),
      now: new Date(), sessionExpiresAt: new Date(Date.now() + 60_000),
    }), /session insert failed/);
    assert.deepEqual(state, { invitationStatus: 'PENDING', acceptedAt: null, userStatus: 'INVITED', passwordHash: null });
  });
});

describe('one-time owner bootstrap', () => {
  it('serializes concurrent attempts and permits exactly one OWNER creation', async () => {
    let created = false;
    const repository = {
      async createInitialOwner(owner: { email: string; displayName: string; passwordHash: string; now: Date }) {
        if (created) throw new OwnerAlreadyProvisionedError();
        created = true;
        assert.equal(owner.passwordHash, 'argon-hash');
        return { id: 'owner-1', email: owner.email, displayName: owner.displayName };
      },
    };
    const service = new OwnerBootstrapService(repository, { passwordHasher: async () => 'argon-hash' });
    const attempts = await Promise.allSettled([
      service.bootstrap({ email: 'owner@example.com', displayName: 'First Owner', password: 'a very long safe passphrase' }),
      service.bootstrap({ email: 'owner@example.com', displayName: 'First Owner', password: 'a very long safe passphrase' }),
    ]);
    assert.equal(attempts.filter((attempt) => attempt.status === 'fulfilled').length, 1);
    assert.equal(attempts.filter((attempt) => attempt.status === 'rejected').length, 1);
  });
});
