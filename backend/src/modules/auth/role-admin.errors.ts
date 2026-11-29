export class RoleAdminDeniedError extends Error {
  constructor(message = 'Insufficient permission to change this role.') {
    super(message);
    this.name = 'RoleAdminDeniedError';
  }
}

export class RoleAdminConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RoleAdminConflictError';
  }
}
