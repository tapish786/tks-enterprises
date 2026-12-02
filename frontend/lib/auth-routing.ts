import type { AuthUser } from './auth-client';

/** UI navigation only; protected backend endpoints remain authorization authority. */
export function getAuthenticatedDestination(user: Pick<AuthUser, 'roleCode'>): string {
  return user.roleCode === 'CUSTOMER' ? '/account' : '/dashboard';
}
