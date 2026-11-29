import argon2 from 'argon2';
import {
  createCsrfToken,
  createSessionToken,
  hashSessionToken,
  requireCsrfSecret,
  SESSION_LIFETIME_MS,
} from './auth.crypto.js';
import { AuthError } from './auth.service.js';
import { InvitationUnavailableError } from './invitation.errors.js';
import type { InvitationRepository } from './invitation.repository.js';
import { toPublicAuthUser } from './auth.types.js';

export interface InvitationServiceOptions {
  csrfSecret?: string;
  passwordHasher?: (password: string) => Promise<string>;
}

export interface AcceptInvitationResult {
  sessionToken: string;
  csrfToken: string;
  user: ReturnType<typeof toPublicAuthUser>;
}

export class InvitationService {
  private readonly csrfSecret: string | undefined;
  private readonly passwordHasher: (password: string) => Promise<string>;

  constructor(
    private readonly repository: InvitationRepository,
    options: InvitationServiceOptions = {},
  ) {
    this.csrfSecret = options.csrfSecret ?? process.env.CSRF_SECRET;
    this.passwordHasher = options.passwordHasher ?? ((password) => argon2.hash(password, { type: argon2.argon2id }));
  }

  async accept(token: string, password: string, now = new Date()): Promise<AcceptInvitationResult> {
    const secret = requireCsrfSecret(this.csrfSecret);
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new AuthError(400, invitationMessage);

    const sessionToken = createSessionToken();
    const sessionExpiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS);
    const passwordHash = await this.passwordHasher(password);

    try {
      const accepted = await this.repository.acceptInvitation({
        tokenHash: hashSessionToken(token),
        passwordHash,
        sessionTokenHash: hashSessionToken(sessionToken),
        now,
        sessionExpiresAt,
      });

      return {
        sessionToken,
        csrfToken: createCsrfToken(accepted.session.id, accepted.session.expiresAt, sessionToken, secret),
        user: toPublicAuthUser(accepted.user),
      };
    } catch (error) {
      if (error instanceof InvitationUnavailableError) throw new AuthError(400, invitationMessage);
      throw error;
    }
  }
}

const invitationMessage = 'Invitation is invalid, expired, or already used.';
