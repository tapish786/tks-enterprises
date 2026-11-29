import type { PrismaClient } from '../../generated/prisma/client.js';
import { OWNER_PROVISIONING_LOCK_KEY } from './owner-lock.js';
import {
  OwnerAlreadyProvisionedError,
  OwnerEmailAlreadyExistsError,
  OwnerRoleMissingError,
} from './owner-bootstrap.errors.js';

export interface NewOwnerAccount {
  email: string;
  displayName: string;
  passwordHash: string;
  now: Date;
}

export interface OwnerBootstrapRepository {
  createInitialOwner(owner: NewOwnerAccount): Promise<{ id: string; email: string; displayName: string }>;
}

export class PrismaOwnerBootstrapRepository implements OwnerBootstrapRepository {
  constructor(private readonly getClient: () => PrismaClient) {}

  async createInitialOwner(owner: NewOwnerAccount): Promise<{ id: string; email: string; displayName: string }> {
    return this.getClient().$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT pg_advisory_xact_lock(${OWNER_PROVISIONING_LOCK_KEY})`;

      const ownerRole = await transaction.role.findUnique({
        where: { code: 'OWNER' },
        select: { id: true },
      });
      if (!ownerRole) throw new OwnerRoleMissingError();

      const existingOwner = await transaction.user.findFirst({
        where: { roleId: ownerRole.id },
        select: { id: true },
      });
      if (existingOwner) throw new OwnerAlreadyProvisionedError();

      const existingEmail = await transaction.user.findUnique({
        where: { email: owner.email },
        select: { id: true },
      });
      if (existingEmail) throw new OwnerEmailAlreadyExistsError();

      return transaction.user.create({
        data: {
          email: owner.email,
          displayName: owner.displayName,
          passwordHash: owner.passwordHash,
          roleId: ownerRole.id,
          status: 'ACTIVE',
          emailVerifiedAt: owner.now,
        },
        select: { id: true, email: true, displayName: true },
      });
    });
  }
}
