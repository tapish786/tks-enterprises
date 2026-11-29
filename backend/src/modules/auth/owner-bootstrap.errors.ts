export class OwnerAlreadyProvisionedError extends Error {
  constructor() {
    super('An OWNER account has already been provisioned.');
    this.name = 'OwnerAlreadyProvisionedError';
  }
}

export class OwnerRoleMissingError extends Error {
  constructor() {
    super('The OWNER role is missing. Run the approved role registry setup before bootstrapping an owner.');
    this.name = 'OwnerRoleMissingError';
  }
}

export class OwnerEmailAlreadyExistsError extends Error {
  constructor() {
    super('The requested email already belongs to a user.');
    this.name = 'OwnerEmailAlreadyExistsError';
  }
}
