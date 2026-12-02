import type { PrismaClient } from '../../generated/prisma/client.js';
import type { CustomerProfile, CustomerProfileRepository } from './customer-profile.service.js';

const publicProfileFields = {
  id: true,
  email: true,
  displayName: true,
  emailVerifiedAt: true,
  createdAt: true,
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
    const prisma = this.getClient();
    const updated = await prisma.user.updateMany({
      where: { id: userId, role: { code: 'CUSTOMER' }, status: 'ACTIVE' },
      data: { displayName },
    });
    return updated.count === 1 ? this.findByUserId(userId) : null;
  }
}
