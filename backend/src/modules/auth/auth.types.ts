export interface AuthUserRecord {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string | null;
  status: string;
  roleCode: string;
  permissions: string[];
}

export interface AuthSessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  user: AuthUserRecord;
}

export interface NewAuthSession {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  createdAt: Date;
}

export interface AuthRepository {
  findUserByEmail(email: string): Promise<AuthUserRecord | null>;
  createSession(session: NewAuthSession): Promise<{ id: string }>;
  findActiveSession(tokenHash: string, now: Date): Promise<AuthSessionRecord | null>;
  revokeSession(tokenHash: string, now: Date): Promise<void>;
}

export interface PublicAuthUser {
  id: string;
  email: string;
  displayName: string;
  roleCode: string;
  permissions: string[];
}

export interface AuthenticatedSession {
  session: AuthSessionRecord;
  sessionToken: string;
}

export interface LoginResult {
  session: AuthSessionRecord;
  sessionToken: string;
  csrfToken: string;
  user: PublicAuthUser;
}

export interface AcceptedInvitationResult {
  user: AuthUserRecord;
  session: AuthSessionRecord;
}

export function toPublicAuthUser(user: AuthUserRecord): PublicAuthUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    roleCode: user.roleCode,
    permissions: [...user.permissions].sort(),
  };
}
