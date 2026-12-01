import { disconnectPrisma, getPrismaClient } from '../src/database/prisma.js';

const permissionRegistry = [
  { code: 'users.read', description: 'View user accounts.' },
  { code: 'users.create', description: 'Create user accounts.' },
  { code: 'users.update', description: 'Update user account details.' },
  { code: 'users.deactivate', description: 'Deactivate user accounts.' },
  { code: 'users.roles.assign', description: 'Assign non-owner roles to users.' },
  { code: 'users.roles.assign_owner', description: 'Assign the OWNER role to a user.' },
  { code: 'roles.read', description: 'View roles and their permissions.' },
  { code: 'roles.manage', description: 'Create and manage non-owner roles.' },
  { code: 'roles.system.manage', description: 'Change system role definitions and permissions.' },
  { code: 'teams.read', description: 'View teams and team memberships.' },
  { code: 'teams.create', description: 'Create teams.' },
  { code: 'teams.update', description: 'Update team details.' },
  { code: 'teams.archive', description: 'Archive teams.' },
  { code: 'teams.members.manage', description: 'Add and remove team members.' },
  { code: 'crm.contacts.read', description: 'View CRM contacts.' },
  { code: 'crm.contacts.create', description: 'Create CRM contacts.' },
  { code: 'crm.contacts.update', description: 'Update CRM contacts.' },
  { code: 'crm.contacts.delete', description: 'Delete or archive CRM contacts.' },
  { code: 'crm.quotes.read', description: 'View quote requests and quotes.' },
  { code: 'crm.quotes.create', description: 'Create quote requests and quotes.' },
  { code: 'crm.quotes.update', description: 'Update quote requests and quotes.' },
  { code: 'crm.quotes.approve', description: 'Approve quotes.' },
  { code: 'projects.read', description: 'View projects.' },
  { code: 'projects.create', description: 'Create projects.' },
  { code: 'projects.update', description: 'Update projects.' },
  { code: 'projects.archive', description: 'Archive projects.' },
  { code: 'projects.tasks.manage', description: 'Create, assign, and update project tasks.' },
  { code: 'cms.posts.read', description: 'View CMS posts.' },
  { code: 'cms.posts.create', description: 'Create CMS posts.' },
  { code: 'cms.posts.update', description: 'Update CMS posts.' },
  { code: 'cms.posts.publish', description: 'Publish and unpublish CMS posts.' },
  { code: 'cms.posts.delete', description: 'Delete CMS posts.' },
  { code: 'cms.categories.manage', description: 'Create, update, and remove CMS categories.' },
  { code: 'cms.media.manage', description: 'Upload, update, and remove CMS media.' },
  { code: 'finance.dashboard.read', description: 'View finance dashboard summaries.' },
  { code: 'finance.invoices.read', description: 'View invoices.' },
  { code: 'finance.invoices.create', description: 'Create invoices.' },
  { code: 'finance.invoices.update', description: 'Update invoices.' },
  { code: 'finance.invoices.void', description: 'Void invoices.' },
  { code: 'finance.payments.read', description: 'View payment records.' },
  { code: 'finance.expenses.read', description: 'View expenses.' },
  { code: 'finance.expenses.create', description: 'Create expenses.' },
  { code: 'finance.expenses.update', description: 'Update expenses.' },
  { code: 'finance.expenses.approve', description: 'Approve expenses.' },
  { code: 'finance.vendors.read', description: 'View vendors.' },
  { code: 'finance.vendors.create', description: 'Create vendors.' },
  { code: 'finance.vendors.update', description: 'Update vendors.' },
  { code: 'finance.reports.read', description: 'View finance reports.' },
] as const;

type PermissionCode = (typeof permissionRegistry)[number]['code'];

const allPermissionCodes: readonly PermissionCode[] = permissionRegistry.map(
  (permission) => permission.code,
);

interface RoleSeed {
  code: string;
  name: string;
  description: string;
  permissions: readonly PermissionCode[];
}

const adminPermissions = allPermissionCodes.filter(
  (code) => code !== 'users.roles.assign_owner' && code !== 'roles.system.manage',
);

const roleRegistry = [
  {
    code: 'OWNER',
    name: 'Owner',
    description: 'Full access to the TKS Enterprises ERP.',
    permissions: allPermissionCodes,
  },
  {
    code: 'ADMIN',
    name: 'Administrator',
    description: 'Administrative access excluding owner assignment and system role changes.',
    permissions: adminPermissions,
  },
  {
    code: 'MANAGER',
    name: 'Manager',
    description: 'Manages CRM and project work with read-only access to other listed areas.',
    permissions: [
      'teams.read',
      'crm.contacts.read',
      'crm.contacts.create',
      'crm.contacts.update',
      'crm.quotes.read',
      'crm.quotes.create',
      'crm.quotes.update',
      'crm.quotes.approve',
      'projects.read',
      'projects.create',
      'projects.update',
      'projects.tasks.manage',
      'cms.posts.read',
      'finance.dashboard.read',
    ],
  },
  {
    code: 'DEVELOPER',
    name: 'Developer',
    description: 'Works on projects and tasks without administrative access.',
    permissions: [
      'teams.read',
      'projects.read',
      'projects.create',
      'projects.update',
      'projects.tasks.manage',
    ],
  },
  {
    code: 'EDITOR',
    name: 'Editor',
    description: 'Creates and publishes website content and manages related CMS assets.',
    permissions: [
      'teams.read',
      'projects.read',
      'cms.posts.read',
      'cms.posts.create',
      'cms.posts.update',
      'cms.posts.publish',
      'cms.categories.manage',
      'cms.media.manage',
    ],
  },
  {
    code: 'ACCOUNTANT',
    name: 'Accountant',
    description: 'Manages routine finance records without invoice voiding or user administration.',
    permissions: [
      'teams.read',
      'crm.contacts.read',
      'crm.quotes.read',
      'finance.dashboard.read',
      'finance.invoices.read',
      'finance.invoices.create',
      'finance.invoices.update',
      'finance.payments.read',
      'finance.expenses.read',
      'finance.expenses.create',
      'finance.expenses.update',
      'finance.expenses.approve',
      'finance.vendors.read',
      'finance.vendors.create',
      'finance.vendors.update',
      'finance.reports.read',
    ],
  },
  {
    code: 'CUSTOMER',
    name: 'Customer',
    description: 'Public customer account with no employee ERP permissions.',
    permissions: [],
  },
] as const satisfies readonly RoleSeed[];

function getPrismaErrorCode(error: unknown): string | undefined {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string' &&
    /^P\d{4}$/.test(error.code)
  ) {
    return error.code;
  }

  return undefined;
}

function isUniqueConstraintError(error: unknown): boolean {
  return getPrismaErrorCode(error) === 'P2002';
}

async function seedRolesAndPermissions(): Promise<void> {
  const prisma = getPrismaClient();
  let seedOperationFailed = false;

  try {
    await prisma.$transaction(async (transaction) => {
      const roleCodes = roleRegistry.map((role) => role.code);
      const roleNames = roleRegistry.map((role) => role.name);
      const existingRoles = await transaction.role.findMany({
        where: {
          OR: [{ code: { in: roleCodes } }, { name: { in: roleNames } }],
        },
        select: { id: true, code: true, name: true },
      });

      const existingRoleCodes = new Set(existingRoles.map((role) => role.code));
      const existingRoleNames = new Map(existingRoles.map((role) => [role.name, role.code]));
      const rolesToCreate = roleRegistry.filter((role) => !existingRoleCodes.has(role.code));

      for (const role of rolesToCreate) {
        const conflictingCode = existingRoleNames.get(role.name);
        if (conflictingCode !== undefined) {
          throw new Error(
            `Cannot seed role ${role.code}: the name "${role.name}" is already used by role ${conflictingCode}.`,
          );
        }
      }

      // Return only rows inserted by this run so existing role mappings remain untouched.
      const createdRoles =
        rolesToCreate.length === 0
          ? []
          : await transaction.role.createManyAndReturn({
              data: rolesToCreate.map((role) => ({
                code: role.code,
                name: role.name,
                description: role.description,
                isSystem: true,
              })),
              select: { id: true, code: true, name: true },
              skipDuplicates: true,
            });

      const rolesInsertedByCode = new Map(createdRoles.map((role) => [role.code, role]));

      // A concurrent insertion can win after the initial lookup. Fail clearly if
      // that row used the requested name for another code; transaction rolls back.
      for (const role of rolesToCreate) {
        if (rolesInsertedByCode.has(role.code)) continue;

        const conflictingName = await transaction.role.findUnique({
          where: { name: role.name },
          select: { code: true },
        });
        if (conflictingName !== null && conflictingName.code !== role.code) {
          throw new Error(
            `Cannot seed role ${role.code}: the name "${role.name}" is already used by role ${conflictingName.code}.`,
          );
        }
      }

      await transaction.permission.createMany({
        data: permissionRegistry.map((permission) => ({
          code: permission.code,
          description: permission.description,
        })),
        skipDuplicates: true,
      });

      const storedPermissions = await transaction.permission.findMany({
        where: { code: { in: [...allPermissionCodes] } },
        select: { id: true, code: true },
      });
      const permissionIds = new Map(
        storedPermissions.map((permission) => [permission.code, permission.id]),
      );

      const rolePermissionRows = createdRoles.flatMap((createdRole) => {
        const definition = roleRegistry.find((role) => role.code === createdRole.code);
        if (definition === undefined) return [];

        return definition.permissions.map((permissionCode) => {
          const permissionId = permissionIds.get(permissionCode);
          if (permissionId === undefined) {
            throw new Error(`Permission ${permissionCode} was not available after seeding.`);
          }

          return { roleId: createdRole.id, permissionId };
        });
      });

      if (rolePermissionRows.length > 0) {
        await transaction.rolePermission.createMany({
          data: rolePermissionRows,
          skipDuplicates: true,
        });
      }
    }, {
      maxWait: 10_000,
      timeout: 30_000,
    });

    console.log('Role and permission seed completed.');
  } catch (error: unknown) {
    seedOperationFailed = true;
    if (error instanceof Error && error.message.startsWith('Cannot seed role ')) {
      throw error;
    }
    if (isUniqueConstraintError(error)) {
      throw new Error(
        'Role and permission seed stopped on a concurrent unique role conflict. Review Role.code and Role.name, then rerun.',
      );
    }
    const errorCode = getPrismaErrorCode(error);
    const safeCode = errorCode === undefined ? '' : ` (Prisma error ${errorCode})`;
    throw new Error(
      `Role and permission seed failed${safeCode}. No partial seed transaction was committed.`,
    );
  } finally {
    try {
      await disconnectPrisma();
    } catch {
      if (seedOperationFailed) {
        console.error('Prisma Client disconnect failed after the seed operation failed.');
      } else {
        throw new Error('Role and permission seed committed, but Prisma Client disconnect failed.');
      }
    }
  }
}

await seedRolesAndPermissions();
