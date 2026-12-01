# Role and permission seeding policy

Run `npm run db:seed` only when intentionally initializing or reconciling the
role and permission registry. The seed is additive: it creates missing role and
permission codes, and assigns baseline permissions only to role rows inserted
by that invocation. Existing role names, descriptions, `isSystem` values,
permission descriptions, user assignments, and role-permission mappings are
preserved. If an expected role name is already used by a different role code,
the seed fails without committing any changes.

The seed never creates users or assigns `OWNER`. Owner assignment must be
performed by a dedicated application service. That service must reject OWNER
assignment by ADMIN and must reject permission grants that are not a subset of
the acting user's effective permissions. Changes to the OWNER role's system
permissions must require the `roles.system.manage` permission.

The current schema does not enforce a single OWNER user. Owner provisioning
must therefore run in a serialized database transaction: acquire a shared
PostgreSQL advisory transaction lock for the owner-provisioning operation,
check the current OWNER assignment while holding that lock, then assign OWNER
and commit. A plain “check then write” sequence permits concurrent requests to
create multiple owners. Restrict direct writes to `User.roleId`; if the
single-owner invariant must also survive privileged direct database writes,
add a database-level constraint or trigger in a separately reviewed migration.

Permission codes for CRM, projects, CMS, and finance are registry entries for
future modules. They do not grant access until the corresponding application
handlers enforce them.
