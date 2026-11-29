import type { PrismaClient } from '../../generated/prisma/client.js';
import { RoleAdminConflictError } from './role-admin.errors.js';
import { mapAuthUser, userWithPermissions } from './auth.repository.js';
import { assertCanAssignRole, assertPermissionGrantSubset } from './role-admin.policy.js';
import { OWNER_PROVISIONING_LOCK_KEY } from './owner-lock.js';

export interface RoleAdminRepository {
  assignUserRole(actorId: string, userId: string, roleCode: string): Promise<void>;
  replaceRolePermissions(actorId: string, roleCode: string, permissionCodes: string[]): Promise<void>;
}

export class PrismaRoleAdminRepository implements RoleAdminRepository {
  constructor(private readonly getClient: () => PrismaClient) {}

  async assignUserRole(actorId: string, userId: string, roleCode: string): Promise<void> {
    await this.getClient().$transaction(async (transaction) => {
      const [actor, target, targetUser] = await Promise.all([
        transaction.user.findUnique({ where: { id: actorId }, include: userWithPermissions }),
        transaction.role.findUnique({ where: { code: roleCode }, select: { id: true, code: true } }),
        transaction.user.findUnique({ where: { id: userId }, select: { id: true } }),
      ]);
      if (!actor || !target || !targetUser) throw new RoleAdminConflictError('User or role was not found.');
      assertCanAssignRole(mapAuthUser(actor), target.code);

      if (target.code === 'OWNER') {
        await transaction.$queryRaw`SELECT pg_advisory_xact_lock(${OWNER_PROVISIONING_LOCK_KEY})`;
        const otherOwner = await transaction.user.findFirst({
          where: { roleId: target.id, id: { not: userId } },
          select: { id: true },
        });
        if (otherOwner) throw new RoleAdminConflictError('An OWNER account is already assigned.');
      }
      await transaction.user.update({ where: { id: userId }, data: { roleId: target.id } });
    });
  }

  async replaceRolePermissions(actorId: string, roleCode: string, permissionCodes: string[]): Promise<void> {
    await this.getClient().$transaction(async (transaction) => {
      const [actor, targetRole, permissions] = await Promise.all([
        transaction.user.findUnique({ where: { id: actorId }, include: userWithPermissions }),
        transaction.role.findUnique({ where: { code: roleCode }, select: { id: true, code: true, isSystem: true } }),
        transaction.permission.findMany({ where: { code: { in: permissionCodes } }, select: { id: true, code: true } }),
      ]);
      if (!actor || !targetRole) throw new RoleAdminConflictError('Role was not found.');
      if (permissions.length !== new Set(permissionCodes).size) {
        throw new RoleAdminConflictError('One or more permissions were not found.');
      }
      assertPermissionGrantSubset(mapAuthUser(actor), targetRole, permissionCodes);
      await transaction.rolePermission.deleteMany({ where: { roleId: targetRole.id } });
      if (permissions.length) {
        await transaction.rolePermission.createMany({
          data: permissions.map(({ id }) => ({ roleId: targetRole.id, permissionId: id })),
        });
      }
    });
  }
}
