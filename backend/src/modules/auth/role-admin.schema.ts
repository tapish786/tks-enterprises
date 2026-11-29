import * as z from 'zod';

export const assignRoleSchema = z.object({ roleCode: z.string().trim().min(1).max(40) }).strict();
export const replaceRolePermissionsSchema = z.object({
  permissionCodes: z.array(z.string().trim().min(1).max(100)).max(200),
}).strict();
