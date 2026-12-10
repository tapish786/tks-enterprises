import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  acceptInvitation,
  AuthClientError,
  changeCustomerPassword,
  loadCurrentUser,
  loadCustomerProfile,
  registerCustomer,
  resendVerification,
  signIn,
  signOut,
  submitAccountDeletionRequest,
  updateCustomerProfile,
  verifyEmail,
} from '../lib/auth-client.ts';

process.env.NEXT_PUBLIC_API_URL = 'https://api.example.test/api/v1';

const originalFetch = globalThis.fetch;
const user = {
  id: 'user-1',
  email: 'person@example.test',
  displayName: 'Test Person',
  roleCode: 'DEVELOPER',
  permissions: ['projects.read', 'teams.read'],
};
const success = {
  success: true,
  data: { user, csrfToken: 'session-bound-csrf-token' },
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('login sends credentials and validates response; logout reuses the in-memory CSRF token', async () => {
  const requests = [];
  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), init });
    return jsonResponse(requests.length === 1 ? success : { success: true, data: { loggedOut: true } });
  };

  assert.deepEqual(await signIn('person@example.test', 'correct password'), user);
  await signOut();

  assert.equal(requests[0].url, 'https://api.example.test/api/v1/auth/login');
  assert.equal(requests[0].init.method, 'POST');
  assert.equal(requests[0].init.credentials, 'include');
  assert.equal(requests[0].init.cache, 'no-store');
  assert.deepEqual(JSON.parse(requests[0].init.body), {
    email: 'person@example.test',
    password: 'correct password',
  });
  assert.equal(requests[1].url, 'https://api.example.test/api/v1/auth/logout');
  assert.equal(requests[1].init.credentials, 'include');
  assert.equal(requests[1].init.headers['X-CSRF-Token'], 'session-bound-csrf-token');
});

test('invalid credentials are surfaced safely with the API status', async () => {
  globalThis.fetch = async () => jsonResponse({
    success: false,
    error: { message: 'Invalid email or password' },
  }, 401);

  await assert.rejects(signIn('nobody@example.test', 'wrong'), (error) => {
    assert.ok(error instanceof AuthClientError);
    assert.equal(error.status, 401);
    assert.equal(error.message, 'Invalid email or password');
    return true;
  });
});

test('registration posts the customer details without credentials and validates its response', async () => {
  let request;
  globalThis.fetch = async (url, init) => {
    request = { url: String(url), init };
    return jsonResponse({
      success: true,
      data: { message: 'If this address can be registered, you will receive a verification code shortly.' },
    }, 202);
  };

  const message = await registerCustomer({
    displayName: 'Test Customer',
    email: 'person@example.test',
    password: 'a secure test passphrase',
  });

  assert.equal(request.url, 'https://api.example.test/api/v1/auth/register');
  assert.equal(request.init.method, 'POST');
  assert.equal(request.init.credentials, 'omit');
  assert.deepEqual(JSON.parse(request.init.body), {
    displayName: 'Test Customer',
    email: 'person@example.test',
    password: 'a secure test passphrase',
  });
  assert.match(message, /verification code shortly/);
  assert.ok(request.init.signal instanceof AbortSignal);
  assert.equal(request.init.signal.aborted, false);
});

test('authentication requests report a controlled timeout instead of remaining pending', async () => {
  globalThis.fetch = async (_url, init) => {
    assert.ok(init.signal instanceof AbortSignal);
    throw new DOMException('request timed out', 'TimeoutError');
  };

  await assert.rejects(registerCustomer({
    displayName: 'Test Customer',
    email: 'person@example.test',
    password: 'a secure test passphrase',
  }), (error) => {
    assert.ok(error instanceof AuthClientError);
    assert.match(error.message, /took too long to respond/);
    return true;
  });
});

test('verification and resend use the public auth endpoints and surface safe API errors', async () => {
  const requests = [];
  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), init });
    return requests.length === 1
      ? jsonResponse({ success: true, data: { message: 'Email verified. You can now sign in.' } })
      : jsonResponse({ success: false, error: { message: 'The verification code is invalid or expired.' } }, 400);
  };

  assert.match(await verifyEmail({ email: 'person@example.test', code: '123456' }), /verified/);
  await assert.rejects(resendVerification('person@example.test'), /invalid or expired/);
  assert.equal(requests[0].url, 'https://api.example.test/api/v1/auth/verify-email');
  assert.equal(requests[0].init.credentials, 'omit');
  assert.deepEqual(JSON.parse(requests[0].init.body), { email: 'person@example.test', code: '123456' });
  assert.equal(requests[1].url, 'https://api.example.test/api/v1/auth/resend-verification');
  assert.deepEqual(JSON.parse(requests[1].init.body), { email: 'person@example.test' });
});

test('session restoration calls /me without caching and retains the returned CSRF token', async () => {
  let request;
  globalThis.fetch = async (url, init) => {
    request = { url: String(url), init };
    return jsonResponse(success);
  };

  assert.deepEqual(await loadCurrentUser(), user);
  assert.equal(request.url, 'https://api.example.test/api/v1/auth/me');
  assert.equal(request.init.credentials, 'include');
  assert.equal(request.init.cache, 'no-store');

  globalThis.fetch = async (_url, init) => {
    assert.equal(init.headers['X-CSRF-Token'], 'session-bound-csrf-token');
    return jsonResponse({ success: true, data: { loggedOut: true } });
  };
  await signOut();
});

test('expired or revoked session responses reject restoration and clear retained CSRF state', async () => {
  globalThis.fetch = async () => jsonResponse(success);
  await loadCurrentUser();

  let url;
  globalThis.fetch = async (requestUrl) => {
    url = String(requestUrl);
    return jsonResponse({ success: false, error: { message: 'Authentication required' } }, 401);
  };
  await assert.rejects(loadCurrentUser(), /Authentication required/);
  assert.equal(url, 'https://api.example.test/api/v1/auth/me');

  await assert.rejects(signOut(), /Authentication required/);
  assert.equal(url, 'https://api.example.test/api/v1/auth/me');
});

test('failed logout sends CSRF and credentials but does not treat the session as revoked', async () => {
  globalThis.fetch = async () => jsonResponse(success);
  await loadCurrentUser();

  let request;
  globalThis.fetch = async (url, init) => {
    request = { url: String(url), init };
    return jsonResponse({ success: false, error: { message: 'Invalid CSRF token' } }, 403);
  };
  await assert.rejects(signOut(), (error) => {
    assert.equal(error.status, 403);
    assert.equal(error.message, 'Invalid CSRF token');
    return true;
  });
  assert.equal(request.url, 'https://api.example.test/api/v1/auth/logout');
  assert.equal(request.init.credentials, 'include');
  assert.equal(request.init.headers['X-CSRF-Token'], 'session-bound-csrf-token');

  globalThis.fetch = async (_url, init) => {
    assert.equal(init.headers['X-CSRF-Token'], 'session-bound-csrf-token');
    return jsonResponse({ success: true, data: { loggedOut: true } });
  };
  await signOut();
});

test('invitation acceptance posts its token and password with credentials and validates the response', async () => {
  let request;
  globalThis.fetch = async (url, init) => {
    request = { url: String(url), init };
    return jsonResponse(success);
  };

  assert.deepEqual(await acceptInvitation('A'.repeat(43), 'a long secure password'), user);
  assert.equal(request.url, 'https://api.example.test/api/v1/auth/invitations/accept');
  assert.equal(request.init.method, 'POST');
  assert.equal(request.init.credentials, 'include');
  assert.deepEqual(JSON.parse(request.init.body), {
    token: 'A'.repeat(43),
    password: 'a long secure password',
  });
});

test('invalid invitation tokens and passwords are rejected before making an API request', async () => {
  let requests = 0;
  globalThis.fetch = async () => {
    requests++;
    return jsonResponse(success);
  };
  await assert.rejects(acceptInvitation('short-token', 'a long secure password'), /invalid or incomplete/);
  await assert.rejects(acceptInvitation('A'.repeat(43), 'too short'), /between 12 and 1024/);
  assert.equal(requests, 0);
});

test('expired and already-used invitations plus an unavailable API produce recoverable errors', async () => {
  globalThis.fetch = async () => jsonResponse({
    success: false,
    error: { message: 'Invitation is invalid, expired, or already used.' },
  }, 400);
  await assert.rejects(acceptInvitation('A'.repeat(43), 'a long secure password'), /expired, or already used/);

  globalThis.fetch = async () => { throw new TypeError('network unavailable'); };
  await assert.rejects(loadCurrentUser(), /Unable to reach the authentication service/);
});

test('customer profile reads are credentialed and profile updates retain CSRF in memory', async () => {
  const profile = {
    id: user.id,
    email: user.email,
    displayName: 'Test Person',
    emailVerifiedAt: '2026-12-01T10:00:00.000Z',
    createdAt: '2026-12-01T09:00:00.000Z',
    lastLoginAt: '2026-12-02T09:00:00.000Z',
    phone: null,
    companyName: null,
    deletionRequest: null,
  };
  const requests = [];
  globalThis.fetch = async (url, init = {}) => {
    requests.push({ url: String(url), init });
    if (requests.length === 1) return jsonResponse(success);
    if (requests.length === 2) return jsonResponse({ success: true, data: { profile } });
    return jsonResponse({ success: true, data: { profile: { ...profile, displayName: 'Updated Customer' } } });
  };

  await loadCurrentUser();
  assert.deepEqual(await loadCustomerProfile(), profile);
  assert.equal(requests[1].url, 'https://api.example.test/api/v1/customer/profile');
  assert.equal(requests[1].init.credentials, 'include');
  assert.equal(requests[1].init.cache, 'no-store');
  assert.deepEqual(await updateCustomerProfile('Updated Customer'), { ...profile, displayName: 'Updated Customer' });
  assert.equal(requests[2].url, 'https://api.example.test/api/v1/customer/profile');
  assert.equal(requests[2].init.method, 'PATCH');
  assert.equal(requests[2].init.credentials, 'include');
  assert.equal(requests[2].init.headers['X-CSRF-Token'], 'session-bound-csrf-token');
  assert.deepEqual(JSON.parse(requests[2].init.body), { displayName: 'Updated Customer' });
});

test('customer profile client rejects unauthorized responses and malformed profile data', async () => {
  globalThis.fetch = async () => jsonResponse({
    success: false,
    error: { message: 'Customer account required' },
  }, 403);
  await assert.rejects(loadCustomerProfile(), (error) => {
    assert.ok(error instanceof AuthClientError);
    assert.equal(error.status, 403);
    return true;
  });

  globalThis.fetch = async () => jsonResponse({ success: true, data: { profile: { email: 'not-a-profile' } } });
  await assert.rejects(loadCustomerProfile(), /invalid profile response/);
});

test('password and deletion actions send CSRF protected authenticated requests', async () => {
  const requests = [];
  globalThis.fetch = async (url, init = {}) => {
    requests.push({ url: String(url), init });
    if (requests.length === 1) return jsonResponse(success);
    if (requests.length === 2) return jsonResponse({ success: true, data: { passwordChanged: true, signedOut: true } });
    return jsonResponse({ success: true, data: { request: { status: 'PENDING' } } }, 202);
  };

  await loadCurrentUser();
  await changeCustomerPassword('current password', 'a new password with 12 chars');
  assert.equal(requests[1].url, 'https://api.example.test/api/v1/customer/password');
  assert.equal(requests[1].init.credentials, 'include');
  assert.equal(requests[1].init.headers['X-CSRF-Token'], 'session-bound-csrf-token');
  assert.deepEqual(JSON.parse(requests[1].init.body), { currentPassword: 'current password', newPassword: 'a new password with 12 chars' });

  // A fresh session is needed after a password change invalidates all sessions.
  globalThis.fetch = async (url, init = {}) => {
    requests.push({ url: String(url), init });
    if (String(url).endsWith('/auth/me')) return jsonResponse(success);
    return jsonResponse({ success: true, data: { request: { status: 'PENDING' } } }, 202);
  };
  await submitAccountDeletionRequest('current password');
  const deletion = requests.at(-1);
  assert.equal(deletion.url, 'https://api.example.test/api/v1/customer/deletion-request');
  assert.equal(deletion.init.headers['X-CSRF-Token'], 'session-bound-csrf-token');
  assert.deepEqual(JSON.parse(deletion.init.body), { currentPassword: 'current password', confirmation: 'DELETE' });
});

test('malformed successful JSON is rejected instead of being trusted as an AuthUser', async () => {
  globalThis.fetch = async () => jsonResponse({
    success: true,
    data: { user: { id: 'user-1' }, csrfToken: 'token' },
  });
  await assert.rejects(signIn('person@example.test', 'password'), /invalid response/);
});
