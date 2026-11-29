import argon2 from 'argon2';
import {
  createSessionToken,
  createCsrfToken,
  hashSessionToken,
  requireCsrfSecret,
  SESSION_LIFETIME_MS,
  verifyCsrfToken,
} from './auth.crypto.js';
import type { AuthRepository, AuthenticatedSession, LoginResult, PublicAuthUser } from './auth.types.js';
import { toPublicAuthUser } from './auth.types.js';

export class AuthError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

export interface AuthServiceOptions {
  csrfSecret?: string;
  passwordVerifier?: (encodedHash: string, password: string) => Promise<boolean>;
  dummyPasswordHash?: string;
}

// This hash is only used to make unknown and inactive accounts pay the same
// Argon2id verification cost. It is not an account credential.
const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$VGtzQXV0aER1bW15U2FsdDAwMQ$mdATuXm693ADiJ3UZELQiEYOyCRUrZLqdK9kFzGFztc';

export class AuthService {
  private readonly passwordVerifier: (encodedHash: string, password: string) => Promise<boolean>;
  private readonly csrfSecret: string | undefined;
  private readonly dummyPasswordHash: string;

  constructor(
    private readonly repository: AuthRepository,
    options: AuthServiceOptions = {},
  ) {
    this.passwordVerifier = options.passwordVerifier ?? ((encodedHash, password) => argon2.verify(encodedHash, password));
    this.csrfSecret = options.csrfSecret ?? process.env.CSRF_SECRET;
    this.dummyPasswordHash = options.dummyPasswordHash ?? DUMMY_PASSWORD_HASH;
  }

  async login(email: string, password: string, now = new Date()): Promise<LoginResult> {
    const secret = this.requireCsrfSecret();
    const user = await this.repository.findUserByEmail(email);
    const mayLogin = user?.status === 'ACTIVE' && user.passwordHash?.startsWith('$argon2id$') === true;
    const hash = mayLogin ? user.passwordHash! : this.dummyPasswordHash;

    let passwordIsValid = false;
    try {
      passwordIsValid = await this.passwordVerifier(hash, password);
    } catch {
      // Malformed hashes still pay the normal verification cost before returning
      // the same failure as a missing, inactive, or incorrect account.
      try {
        await this.passwordVerifier(this.dummyPasswordHash, password);
      } catch {
        // Invalid credentials remain indistinguishable to the caller.
      }
    }

    if (!mayLogin || !passwordIsValid || !user) {
      throw new AuthError(401, 'Invalid email or password');
    }

    const sessionToken = createSessionToken();
    const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS);
    const created = await this.repository.createSession({
      userId: user.id,
      tokenHash: hashSessionToken(sessionToken),
      expiresAt,
      createdAt: now,
    });
    const session = {
      id: created.id,
      userId: user.id,
      tokenHash: hashSessionToken(sessionToken),
      expiresAt,
      revokedAt: null,
      user,
    };

    return {
      session,
      sessionToken,
      csrfToken: createCsrfToken(session.id, expiresAt, sessionToken, secret),
      user: toPublicAuthUser(user),
    };
  }

  async authenticate(sessionToken: string, now = new Date()): Promise<AuthenticatedSession | null> {
    const tokenHash = hashSessionToken(sessionToken);
    const session = await this.repository.findActiveSession(tokenHash, now);
    return session ? { session, sessionToken } : null;
  }

  csrfToken(authenticated: AuthenticatedSession, now = new Date()): string {
    return createCsrfToken(
      authenticated.session.id,
      authenticated.session.expiresAt,
      authenticated.sessionToken,
      this.requireCsrfSecret(),
    );
  }

  verifyCsrfToken(authenticated: AuthenticatedSession, token: string, now = new Date()): boolean {
    return verifyCsrfToken(
      token,
      authenticated.session.id,
      authenticated.session.expiresAt,
      authenticated.sessionToken,
      this.csrfSecret ?? '',
      now,
    );
  }

  async logout(authenticated: AuthenticatedSession, now = new Date()): Promise<void> {
    await this.repository.revokeSession(authenticated.session.tokenHash, now);
  }

  publicUser(authenticated: AuthenticatedSession): PublicAuthUser {
    return toPublicAuthUser(authenticated.session.user);
  }

  private requireCsrfSecret(): string {
    return requireCsrfSecret(this.csrfSecret);
  }
}
