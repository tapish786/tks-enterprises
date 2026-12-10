export interface CustomerProfile {
  id: string;
  email: string;
  displayName: string;
  emailVerifiedAt: Date | null;
  createdAt: Date;
  lastLoginAt: Date | null;
  phone: string | null;
  companyName: string | null;
  deletionRequest: AccountDeletionRequestSummary | null;
}

export interface AccountDeletionRequestSummary {
  status: 'PENDING' | 'REVIEWED' | 'CANCELLED';
  requestedAt: Date;
}

export interface CustomerProfileRepository {
  findByUserId(userId: string): Promise<CustomerProfile | null>;
  updateDisplayName(userId: string, displayName: string): Promise<CustomerProfile | null>;
  updateProfile(userId: string, input: { displayName: string; phone?: string | null; companyName?: string | null }): Promise<CustomerProfile | null>;
  findPasswordHash(userId: string): Promise<string | null>;
  updatePasswordAndRevokeSessions(userId: string, currentPasswordHash: string, newPasswordHash: string, now: Date): Promise<void>;
  requestDeletion(userId: string, now: Date): Promise<AccountDeletionRequestSummary>;
}

export class CustomerProfileService {
  constructor(
    private readonly repository: CustomerProfileRepository,
    private readonly passwordVerifier: (hash: string, password: string) => Promise<boolean> = (hash, password) => import('argon2').then(({ default: argon2 }) => argon2.verify(hash, password)),
    private readonly passwordHasher: (password: string) => Promise<string> = (password) => import('argon2').then(({ default: argon2 }) => argon2.hash(password, { type: argon2.argon2id })),
  ) {}

  getProfile(userId: string): Promise<CustomerProfile | null> {
    return this.repository.findByUserId(userId);
  }

  updateDisplayName(userId: string, displayName: string): Promise<CustomerProfile | null> {
    return this.repository.updateDisplayName(userId, displayName);
  }

  updateProfile(userId: string, input: { displayName: string; phone?: string | null; companyName?: string | null }): Promise<CustomerProfile | null> {
    return this.repository.updateProfile(userId, input);
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string, now = new Date()): Promise<void> {
    const hash = await this.repository.findPasswordHash(userId);
    let valid = false;
    try { valid = Boolean(hash) && await this.passwordVerifier(hash!, currentPassword); } catch { valid = false; }
    if (!valid) throw new Error('CURRENT_PASSWORD_INVALID');
    const newHash = await this.passwordHasher(newPassword);
    await this.repository.updatePasswordAndRevokeSessions(userId, hash!, newHash, now);
  }

  async requestDeletion(userId: string, currentPassword: string, now = new Date()): Promise<AccountDeletionRequestSummary> {
    const hash = await this.repository.findPasswordHash(userId);
    let valid = false;
    try { valid = Boolean(hash) && await this.passwordVerifier(hash!, currentPassword); } catch { valid = false; }
    if (!valid) throw new Error('CURRENT_PASSWORD_INVALID');
    return this.repository.requestDeletion(userId, now);
  }
}
