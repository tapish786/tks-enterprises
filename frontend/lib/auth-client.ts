export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  roleCode: string;
  permissions: string[];
}

export interface CustomerProfile {
  id: string;
  email: string;
  displayName: string;
  emailVerifiedAt: string | null;
  createdAt: string;
  lastLoginAt: string | null;
  phone: string | null;
  companyName: string | null;
  deletionRequest: { status: 'PENDING' | 'REVIEWED' | 'CANCELLED'; requestedAt: string } | null;
}

interface AuthSuccessResponse {
  success: true;
  data: Record<string, unknown>;
}

interface AuthFailureResponse {
  success: false;
  error: { message: string };
}

type AuthResponse = AuthSuccessResponse | AuthFailureResponse;

export class AuthClientError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null) {
    super(message);
    this.name = 'AuthClientError';
    this.status = status;
  }
}

let csrfToken: string | null = null;
let csrfTokenVersion = 0;
const AUTH_REQUEST_TIMEOUT_MS = 20_000;

function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL;
  if (configured) return configured.replace(/\/+$/, '');
  if (process.env.NODE_ENV === 'development') return 'http://localhost:5000/api/v1';
  throw new Error('The authentication API is not configured.');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAuthUser(value: unknown): value is AuthUser {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.email === 'string' &&
    typeof value.displayName === 'string' &&
    typeof value.roleCode === 'string' &&
    Array.isArray(value.permissions) &&
    value.permissions.every((permission) => typeof permission === 'string')
  );
}

async function readAuthResponse(response: Response): Promise<AuthResponse> {
  try {
    const payload: unknown = await response.json();
    if (!isRecord(payload) || typeof payload.success !== 'boolean') {
      return { success: false, error: { message: 'The server returned an invalid response.' } };
    }

    if (payload.success) {
      if (isRecord(payload.data)) return { success: true, data: payload.data };
      return { success: false, error: { message: 'The server returned an invalid response.' } };
    }

    const message = isRecord(payload.error) && typeof payload.error.message === 'string'
      ? payload.error.message
      : 'The request could not be completed.';
    return { success: false, error: { message } };
  } catch {
    return { success: false, error: { message: 'The server returned an invalid response.' } };
  }
}

async function requestAuth(path: string, init: RequestInit): Promise<{ response: Response; result: AuthResponse }> {
  let apiUrl: string;
  try {
    apiUrl = `${getApiBaseUrl()}${path}`;
  } catch (error) {
    throw new AuthClientError(error instanceof Error ? error.message : 'The authentication API is not configured.', null);
  }

  let response: Response;
  try {
    response = await fetch(apiUrl, {
      ...init,
      signal: init.signal ?? AbortSignal.timeout(AUTH_REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new AuthClientError('The authentication service took too long to respond. Please try again.', null);
    }
    throw new AuthClientError('Unable to reach the authentication service. Please try again.', null);
  }

  return { response, result: await readAuthResponse(response) };
}

function requireUserSuccess(
  response: Response,
  result: AuthResponse,
  fallback: string,
): { user: AuthUser; csrfToken: string } {
  if (!response.ok || !result.success) {
    throw new AuthClientError(result.success ? fallback : result.error.message, response.status);
  }
  const { user, csrfToken: token } = result.data;
  if (!isAuthUser(user) || typeof token !== 'string' || token.length === 0) {
    throw new AuthClientError('The server returned an invalid response.', response.status);
  }
  return { user, csrfToken: token };
}

function requireLogoutSuccess(response: Response, result: AuthResponse): void {
  if (!response.ok || !result.success) {
    throw new AuthClientError(
      result.success ? 'Unable to sign out. Please try again.' : result.error.message,
      response.status,
    );
  }
  if (result.data.loggedOut !== true) {
    throw new AuthClientError('The server returned an invalid response.', response.status);
  }
}

export async function signIn(email: string, password: string): Promise<AuthUser> {
  const requestVersion = ++csrfTokenVersion;
  const { response, result } = await requestAuth('/auth/login', {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
  });
  const data = requireUserSuccess(response, result, 'Unable to sign in. Please try again.');

  if (requestVersion === csrfTokenVersion) csrfToken = data.csrfToken;
  return data.user;
}

export async function loadCurrentUser(): Promise<AuthUser> {
  const requestVersion = ++csrfTokenVersion;
  try {
    const { response, result } = await requestAuth('/auth/me', {
      credentials: 'include',
      cache: 'no-store',
    });
    const data = requireUserSuccess(response, result, 'Your session could not be loaded.');
    if (requestVersion === csrfTokenVersion) csrfToken = data.csrfToken;
    return data.user;
  } catch (error) {
    if (requestVersion === csrfTokenVersion) csrfToken = null;
    throw error;
  }
}

export async function signOut(): Promise<void> {
  if (!csrfToken) await loadCurrentUser();
  const requestVersion = ++csrfTokenVersion;
  const { response, result } = await requestAuth('/auth/logout', {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers: { 'X-CSRF-Token': csrfToken ?? '' },
  });
  requireLogoutSuccess(response, result);
  csrfToken = null;
  csrfTokenVersion = Math.max(csrfTokenVersion, requestVersion) + 1;
}

export async function acceptInvitation(token: string, password: string): Promise<AuthUser> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
    throw new AuthClientError('This invitation link is invalid or incomplete.', 400);
  }
  if (password.length < 12 || password.length > 1024) {
    throw new AuthClientError('Password must be between 12 and 1024 characters.', 400);
  }

  const requestVersion = ++csrfTokenVersion;
  const { response, result } = await requestAuth('/auth/invitations/accept', {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, password }),
  });
  const data = requireUserSuccess(response, result, 'Unable to accept this invitation. Please try again.');
  if (requestVersion === csrfTokenVersion) csrfToken = data.csrfToken;
  return data.user;
}

function isCustomerProfile(value: unknown): value is CustomerProfile {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.email === 'string'
    && typeof value.displayName === 'string'
    && (value.emailVerifiedAt === null || typeof value.emailVerifiedAt === 'string')
    && typeof value.createdAt === 'string'
    && (value.lastLoginAt === null || typeof value.lastLoginAt === 'string')
    && (value.phone === null || typeof value.phone === 'string')
    && (value.companyName === null || typeof value.companyName === 'string')
    && (value.deletionRequest === null || (isRecord(value.deletionRequest) && ['PENDING', 'REVIEWED', 'CANCELLED'].includes(String(value.deletionRequest.status)) && typeof value.deletionRequest.requestedAt === 'string'));
}

function requireCustomerProfileSuccess(response: Response, result: AuthResponse): CustomerProfile {
  if (!response.ok || !result.success) {
    throw new AuthClientError(result.success ? 'Unable to load your customer profile.' : result.error.message, response.status);
  }
  if (!isCustomerProfile(result.data.profile)) {
    throw new AuthClientError('The server returned an invalid profile response.', response.status);
  }
  return result.data.profile;
}

export async function loadCustomerProfile(): Promise<CustomerProfile> {
  const { response, result } = await requestAuth('/customer/profile', {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
  });
  return requireCustomerProfileSuccess(response, result);
}

export async function updateCustomerProfile(displayName: string): Promise<CustomerProfile> {
  if (!csrfToken) await loadCurrentUser();
  const { response, result } = await requestAuth('/customer/profile', {
    method: 'PATCH',
    credentials: 'include',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' },
    body: JSON.stringify({ displayName }),
  });
  return requireCustomerProfileSuccess(response, result);
}

export async function saveCustomerProfile(input: { displayName: string; phone: string | null; companyName: string | null }): Promise<CustomerProfile> {
  if (!csrfToken) await loadCurrentUser();
  const { response, result } = await requestAuth('/customer/profile', {
    method: 'PATCH', credentials: 'include', cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' },
    body: JSON.stringify(input),
  });
  return requireCustomerProfileSuccess(response, result);
}

export async function changeCustomerPassword(currentPassword: string, newPassword: string): Promise<void> {
  if (!csrfToken) await loadCurrentUser();
  const { response, result } = await requestAuth('/customer/password', {
    method: 'POST', credentials: 'include', cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  if (!response.ok || !result.success || result.data.passwordChanged !== true) {
    throw new AuthClientError(result.success ? 'Unable to change your password.' : result.error.message, response.status);
  }
  csrfToken = null;
  csrfTokenVersion++;
}

export async function submitAccountDeletionRequest(currentPassword: string): Promise<void> {
  if (!csrfToken) await loadCurrentUser();
  const { response, result } = await requestAuth('/customer/deletion-request', {
    method: 'POST', credentials: 'include', cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' },
    body: JSON.stringify({ currentPassword, confirmation: 'DELETE' }),
  });
  if (!response.ok || !result.success || !isRecord(result.data.request)) {
    throw new AuthClientError(result.success ? 'Unable to submit your request.' : result.error.message, response.status);
  }
}

async function publicPost<T extends Record<string, unknown>>(
  path: string,
  body: unknown,
  validate: (data: Record<string, unknown>) => data is T,
  headers: Record<string, string> = {},
): Promise<T> {
  const { response, result } = await requestAuth(path, {
    method: 'POST',
    credentials: 'omit',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  if (!response.ok || !result.success) {
    throw new AuthClientError(result.success ? 'The request could not be completed.' : result.error.message, response.status);
  }
  if (!validate(result.data)) throw new AuthClientError('The server returned an invalid response.', response.status);
  return result.data;
}

function hasMessage(data: Record<string, unknown>): data is Record<string, unknown> & { message: string } {
  return typeof data.message === 'string';
}

export async function registerCustomer(input: { displayName: string; email: string; password: string }): Promise<string> {
  const result = await publicPost('/auth/register', input, hasMessage);
  return result.message;
}

export async function verifyEmail(input: { email: string; code: string }): Promise<string> {
  const result = await publicPost('/auth/verify-email', input, hasMessage);
  return result.message;
}

export async function resendVerification(email: string): Promise<string> {
  const result = await publicPost('/auth/resend-verification', { email }, hasMessage);
  return result.message;
}

