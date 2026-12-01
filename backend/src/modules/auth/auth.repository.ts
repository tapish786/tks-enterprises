import type { PrismaClient } from '../../generated/prisma/client.js';
import type { AuthRepository, AuthSessionRecord, AuthUserRecord, NewAuthSession } from './auth.types.js';

export const userWithPermissions = {
  role: {
    include: {
      permissions: {
        include: { permission: true },
      },
    },
  },
} as const;

export function mapAuthUser(user: {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string | null;
  status: string;
  role: { code: string; permissions: { permission: { code: string } }[] };
}): AuthUserRecord {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    passwordHash: user.passwordHash,
    status: user.status,
    roleCode: user.role.code,
    permissions: user.role.permissions.map(({ permission }) => permission.code),
  };
}

export class PrismaAuthRepository implements AuthRepository {
  constructor(private readonly getClient: () => PrismaClient) {}

  async findUserByEmail(email: string): Promise<AuthUserRecord | null> {
    const user = await this.getClient().user.findUnique({
      where: { email },
      include: userWithPermissions,
    });
    return user ? mapAuthUser(user) : null;
  }

  async createSession(session: NewAuthSession): Promise<{ id: string }> {
    const prisma = this.getClient();
    return prisma.$transaction(async (transaction) => {
      const created = await transaction.authSession.create({
        data: {
          userId: session.userId,
          tokenHash: session.tokenHash,
          expiresAt: session.expiresAt,
          createdAt: session.createdAt,
        },
        select: { id: true },
      });
      await transaction.user.update({
        where: { id: session.userId },
        data: { lastLoginAt: session.createdAt },
      });
      return created;
    });
  }

  async findActiveSession(tokenHash: string, now: Date): Promise<AuthSessionRecord | null> {
    const session = await this.getClient().authSession.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: now },
        user: { status: 'ACTIVE' },
      },
      include: { user: { include: userWithPermissions } },
    });

    if (!session) return null;
    return {
      id: session.id,
      userId: session.userId,
      tokenHash: session.tokenHash,
      expiresAt: session.expiresAt,
      revokedAt: session.revokedAt,
      user: mapAuthUser(session.user),
    };
  }

  async revokeSession(tokenHash: string, now: Date): Promise<void> {
    await this.getClient().authSession.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: now },
    });
  }
}
