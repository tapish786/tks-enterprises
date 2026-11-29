import type { PrismaClient } from '../../generated/prisma/client.js';
import type { AcceptedInvitationResult, AuthSessionRecord, AuthUserRecord } from './auth.types.js';
import { mapAuthUser, userWithPermissions } from './auth.repository.js';
import { InvitationUnavailableError } from './invitation.errors.js';
import { OWNER_PROVISIONING_LOCK_KEY } from './owner-lock.js';

export interface AcceptInvitationTransactionInput {
  tokenHash: string;
  passwordHash: string;
  sessionTokenHash: string;
  now: Date;
  sessionExpiresAt: Date;
}

export interface InvitationRepository {
  acceptInvitation(input: AcceptInvitationTransactionInput): Promise<AcceptedInvitationResult>;
}

export class PrismaInvitationRepository implements InvitationRepository {
  constructor(private readonly getClient: () => PrismaClient) {}

  async acceptInvitation(input: AcceptInvitationTransactionInput): Promise<AcceptedInvitationResult> {
    return this.getClient().$transaction(async (transaction) => {
      const invitation = await transaction.invitation.findUnique({
        where: { tokenHash: input.tokenHash },
        include: { user: { include: userWithPermissions } },
      });

      if (
        !invitation ||
        invitation.status !== 'PENDING' ||
        invitation.revokedAt !== null ||
        invitation.acceptedAt !== null ||
        invitation.expiresAt <= input.now ||
        invitation.user.status !== 'INVITED' ||
        invitation.user.passwordHash !== null
      ) {
        throw new InvitationUnavailableError();
      }

      if (invitation.user.role.code === 'OWNER') {
        await transaction.$queryRaw`SELECT pg_advisory_xact_lock(${OWNER_PROVISIONING_LOCK_KEY})`;
        const otherOwner = await transaction.user.findFirst({
          where: {
            roleId: invitation.user.roleId,
            id: { not: invitation.userId },
          },
          select: { id: true },
        });
        if (otherOwner) throw new InvitationUnavailableError();
      }

      const consumed = await transaction.invitation.updateMany({
        where: {
          id: invitation.id,
          status: 'PENDING',
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: input.now },
        },
        data: { status: 'ACCEPTED', acceptedAt: input.now },
      });
      if (consumed.count !== 1) throw new InvitationUnavailableError();

      const activated = await transaction.user.updateMany({
        where: { id: invitation.userId, status: 'INVITED', passwordHash: null },
        data: {
          passwordHash: input.passwordHash,
          status: 'ACTIVE',
          emailVerifiedAt: input.now,
          lastLoginAt: input.now,
        },
      });
      if (activated.count !== 1) throw new InvitationUnavailableError();

      const session = await transaction.authSession.create({
        data: {
          userId: invitation.userId,
          tokenHash: input.sessionTokenHash,
          expiresAt: input.sessionExpiresAt,
          createdAt: input.now,
        },
      });
      const user = await transaction.user.findUnique({
        where: { id: invitation.userId },
        include: userWithPermissions,
      });
      if (!user) throw new InvitationUnavailableError();

      const mappedUser: AuthUserRecord = mapAuthUser(user);
      const mappedSession: AuthSessionRecord = {
        id: session.id,
        userId: session.userId,
        tokenHash: session.tokenHash,
        expiresAt: session.expiresAt,
        revokedAt: session.revokedAt,
        user: mappedUser,
      };

      return { user: mappedUser, session: mappedSession };
    });
  }
}
