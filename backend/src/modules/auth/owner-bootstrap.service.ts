import argon2 from 'argon2';
import * as z from 'zod';
import type { OwnerBootstrapRepository } from './owner-bootstrap.repository.js';

const ownerInputSchema = z.object({
  email: z.string().trim().email().max(320).transform((email) => email.toLowerCase()),
  displayName: z.string().trim().min(2).max(120),
  password: z.string().min(16).max(1024),
});

export interface OwnerBootstrapServiceOptions {
  passwordHasher?: (password: string) => Promise<string>;
}

export class OwnerBootstrapService {
  private readonly passwordHasher: (password: string) => Promise<string>;

  constructor(
    private readonly repository: OwnerBootstrapRepository,
    options: OwnerBootstrapServiceOptions = {},
  ) {
    this.passwordHasher = options.passwordHasher ?? ((password) => argon2.hash(password, { type: argon2.argon2id }));
  }

  async bootstrap(input: { email: string; displayName: string; password: string }, now = new Date()) {
    const parsed = ownerInputSchema.parse(input);
    const passwordHash = await this.passwordHasher(parsed.password);
    return this.repository.createInitialOwner({
      email: parsed.email,
      displayName: parsed.displayName,
      passwordHash,
      now,
    });
  }
}
