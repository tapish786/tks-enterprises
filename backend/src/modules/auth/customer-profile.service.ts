export interface CustomerProfile {
  id: string;
  email: string;
  displayName: string;
  emailVerifiedAt: Date | null;
  createdAt: Date;
}

export interface CustomerProfileRepository {
  findByUserId(userId: string): Promise<CustomerProfile | null>;
  updateDisplayName(userId: string, displayName: string): Promise<CustomerProfile | null>;
}

export class CustomerProfileService {
  constructor(private readonly repository: CustomerProfileRepository) {}

  getProfile(userId: string): Promise<CustomerProfile | null> {
    return this.repository.findByUserId(userId);
  }

  updateDisplayName(userId: string, displayName: string): Promise<CustomerProfile | null> {
    return this.repository.updateDisplayName(userId, displayName);
  }
}
