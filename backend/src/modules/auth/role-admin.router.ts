import { Router, type Response } from 'express';
import { AuthService } from './auth.service.js';
import { requireAuthenticated, requireCsrfToken } from './auth.middleware.js';
import { validateBody, type ValidatedRequest } from '../../middleware/validate.js';
import { assignRoleSchema, replaceRolePermissionsSchema } from './role-admin.schema.js';
import type { RoleAdminRepository } from './role-admin.repository.js';

export function createRoleAdminRouter(authService: AuthService, repository: RoleAdminRepository) {
  const router = Router();
  router.use(requireAuthenticated(authService), requireCsrfToken(authService));

  router.put('/users/:userId/role', validateBody(assignRoleSchema), async (request, response) => {
    const actor = request.auth;
    if (!actor) throw new Error('Authentication middleware did not attach a session.');
    await repository.assignUserRole(actor.session.userId, request.params.userId!,
      (request as ValidatedRequest<typeof assignRoleSchema>).body.roleCode);
    (response as Response).status(200).json({ success: true, data: { updated: true } });
  });

  router.put('/roles/:roleCode/permissions', validateBody(replaceRolePermissionsSchema), async (request, response) => {
    const actor = request.auth;
    if (!actor) throw new Error('Authentication middleware did not attach a session.');
    await repository.replaceRolePermissions(actor.session.userId, request.params.roleCode!,
      (request as ValidatedRequest<typeof replaceRolePermissionsSchema>).body.permissionCodes);
    (response as Response).status(200).json({ success: true, data: { updated: true } });
  });
  return router;
}
