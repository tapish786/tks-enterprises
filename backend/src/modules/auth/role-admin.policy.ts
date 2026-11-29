import { RoleAdminDeniedError } from './role-admin.errors.js';

export interface RoleActor {
  status: string;
  roleCode: string;
  permissions: string[];
}

export function assertCanAssignRole(actor: RoleActor, targetRoleCode: string): void {
  if (actor.status !== 'ACTIVE') throw new RoleAdminDeniedError();
  if (targetRoleCode === 'OWNER') {
    if (actor.roleCode !== 'OWNER' || !actor.permissions.includes('users.roles.assign_owner')) {
      throw new RoleAdminDeniedError('Only an OWNER can assign the OWNER role.');
    }
    return;
  }
  if (!actor.permissions.includes('users.roles.assign')) throw new RoleAdminDeniedError();
}

export function assertPermissionGrantSubset(
  actor: RoleActor,
  targetRole: { code: string; isSystem: boolean },
  requestedPermissionCodes: string[],
): void {
  if (actor.status !== 'ACTIVE') throw new RoleAdminDeniedError();
  if (targetRole.code === 'CUSTOMER' && requestedPermissionCodes.length > 0) {
    throw new RoleAdminDeniedError('The CUSTOMER role cannot receive employee ERP permissions.');
  }
  if (targetRole.code === 'OWNER' && actor.roleCode !== 'OWNER') {
    throw new RoleAdminDeniedError('Only an OWNER can change OWNER permissions.');
  }
  const managementPermission = targetRole.isSystem ? 'roles.system.manage' : 'roles.manage';
  if (!actor.permissions.includes(managementPermission)) throw new RoleAdminDeniedError();
  if (requestedPermissionCodes.some((code) => !actor.permissions.includes(code))) {
    throw new RoleAdminDeniedError('Granted permissions must be a subset of the actor’s permissions.');
  }
}
