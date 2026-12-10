import type { PrismaClient } from '../../generated/prisma/client.js';
import type { CustomerProfile, CustomerProfileRepository } from './customer-profile.service.js';

const publicProfileFields = {
  id: true,
  email: true,
  displayName: true,
  emailVerifiedAt: true,
  createdAt: true,
  lastLoginAt: true,
  phone: true,
  companyName: true,
  deletionRequest: { select: { status: true, requestedAt: true } },
} as const;

export class PrismaCustomerProfileRepository implements CustomerProfileRepository {
  constructor(private readonly getClient: () => PrismaClient) {}

  findByUserId(userId: string): Promise<CustomerProfile | null> {
    return this.getClient().user.findFirst({
      where: { id: userId, role: { code: 'CUSTOMER' }, status: 'ACTIVE' },
      select: publicProfileFields,
    });
  }

  async updateDisplayName(userId: string, displayName: string): Promise<CustomerProfile | null> {
    const updated = await this.getClient().user.updateMany({
      where: { id: userId, role: { code: 'CUSTOMER' }, status: 'ACTIVE' },
      data: { displayName },
    });
    return updated.count === 1 ? this.findByUserId(userId) : null;
  }

  async updateProfile(userId: string, input: { displayName: string; phone?: string | null; companyName?: string | null }): Promise<CustomerProfile | null> {
    const prisma = this.getClient();
    const data = {
      displayName: input.displayName,
      ...(input.phone === undefined ? {} : { phone: input.phone }),
      ...(input.companyName === undefined ? {} : { companyName: input.companyName }),
    };
    const updated = await prisma.user.updateMany({
      where: { id: userId, role: { code: 'CUSTOMER' }, status: 'ACTIVE' },
      data,
    });
    return updated.count === 1 ? this.findByUserId(userId) : null;
  }

  async findPasswordHash(userId: string): Promise<string | null> {
    const user = await this.getClient().user.findFirst({
      where: { id: userId, role: { code: 'CUSTOMER' }, status: 'ACTIVE' },
      select: { passwordHash: true },
    });
    return user?.passwordHash ?? null;
  }

  async updatePasswordAndRevokeSessions(userId: string, currentPasswordHash: string, newPasswordHash: string, now: Date): Promise<void> {
    const prisma = this.getClient();
    await prisma.$transaction(async (transaction) => {
      const updated = await transaction.user.updateMany({
        where: { id: userId, role: { code: 'CUSTOMER' }, status: 'ACTIVE', passwordHash: currentPasswordHash },
        data: { passwordHash: newPasswordHash },
      });
      if (updated.count !== 1) throw new Error('CURRENT_PASSWORD_INVALID');
      await transaction.authSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });
    });
  }

  async requestDeletion(userId: string, now: Date) {
    const request = await this.getClient().accountDeletionRequest.upsert({
      where: { userId },
      create: { userId, status: 'PENDING', requestedAt: now },
      update: { status: 'PENDING', requestedAt: now, reviewedAt: null },
      select: { status: true, requestedAt: true },
    });
    return request as { status: 'PENDING' | 'REVIEWED' | 'CANCELLED'; requestedAt: Date };
  }
}
