export class InvitationUnavailableError extends Error {
  constructor() {
    super('Invitation is invalid, expired, or already used.');
    this.name = 'InvitationUnavailableError';
  }
}
