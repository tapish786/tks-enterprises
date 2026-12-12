import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import { createApp } from '../src/app.js';
import { createApiRateLimiter } from '../src/config/rateLimit.js';
import { ContactService, type ContactRepository } from '../src/modules/contact/contact.service.js';
import { createContactRouter, getContactRateLimitPolicy } from '../src/modules/contact/contact.router.js';

const savedEnvironment = {
  BUSINESS_NOTIFICATION_EMAIL: process.env.BUSINESS_NOTIFICATION_EMAIL,
  OUTBOX_ENCRYPTION_KEY: process.env.OUTBOX_ENCRYPTION_KEY,
};

before(() => {
  process.env.BUSINESS_NOTIFICATION_EMAIL = 'business@example.test';
  process.env.OUTBOX_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64');
});

after(() => {
  for (const [key, value] of Object.entries(savedEnvironment)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function startApp(contactRepository: ContactRepository) {
  const server = createApp({ contactRepository }).listen(0);
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return { server, baseUrl: `http://127.0.0.1:${address.port}/api/v1` };
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

function startContactRouter(environment: string) {
  const app = express();
  app.use('/api/v1', createApiRateLimiter());
  app.use(express.json());
  app.use('/api/v1/contact', createContactRouter(new ContactService({
    async create(input) {
      return { id: input.enquiryId, createdAt: input.now, duplicate: false };
    },
  }), environment));
  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return { server, baseUrl: `http://127.0.0.1:${address.port}/api/v1/contact` };
}

const validBody = {
  name: 'Customer Name',
  email: 'CUSTOMER@example.test',
  service: 'Other',
  message: 'Please contact me about a new website project.',
  website: '',
};
const idempotencyKey = '00000000-0000-4000-8000-000000000101';

describe('public contact API', () => {
  it('uses separate development and production contact rate-limit policies', () => {
    assert.deepEqual(getContactRateLimitPolicy('development'), {
      windowMs: 60 * 60 * 1000,
      limit: 20,
      message: 'Too many test enquiries. Please wait before trying again.',
    });
    assert.deepEqual(getContactRateLimitPolicy('production'), {
      windowMs: 60 * 60 * 1000,
      limit: 5,
      message: 'Too many enquiries. Please try again later.',
    });
    assert.deepEqual(getContactRateLimitPolicy('test'), getContactRateLimitPolicy('production'));
    assert.deepEqual(getContactRateLimitPolicy(undefined), getContactRateLimitPolicy('production'));
  });

  it('allows localhost development iteration beyond the production contact threshold', async () => {
    const { server, baseUrl } = startContactRouter('development');
    try {
      for (let index = 0; index < 20; index += 1) {
        const response = await fetch(baseUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
          body: JSON.stringify(validBody),
        });
        assert.equal(response.status, 201);
      }
      const overLimit = await fetch(baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify(validBody),
      });
      assert.equal(overLimit.status, 429);
      assert.ok(Number(overLimit.headers.get('retry-after')) > 0);
    } finally {
      server.close();
    }
  });

  it('keeps the production limit and returns Retry-After when exceeded', async () => {
    const { server, baseUrl } = startContactRouter('production');
    try {
      for (let index = 0; index < 5; index += 1) {
        const response = await fetch(baseUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
          body: JSON.stringify(validBody),
        });
        assert.equal(response.status, 201);
      }

      const limited = await fetch(baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify(validBody),
      });
      assert.equal(limited.status, 429);
      assert.ok(Number(limited.headers.get('retry-after')) > 0);
      assert.deepEqual(await limited.json(), {
        success: false,
        error: { message: 'Too many enquiries. Please try again later.' },
      });
    } finally {
      server.close();
    }
  });

  it('uses Render’s forwarded client IP despite malformed or spoofed X-Forwarded-For prefixes', async () => {
    let writes = 0;
    const { server, baseUrl } = startApp({
      async create(input) {
        writes += 1;
        return { id: input.enquiryId, createdAt: input.now, duplicate: false };
      },
    });
    const submit = (forwardedFor: string) => fetch(`${baseUrl}/contact`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
        'X-Forwarded-For': forwardedFor,
      },
      body: JSON.stringify(validBody),
    });

    try {
      for (let index = 1; index <= 5; index += 1) {
        // The rightmost address represents the client address appended by the
        // trusted Render ingress; the caller-controlled prefix must not split
        // one client's rate-limit bucket.
        const spoofedPrefix = index === 1 ? 'not-an-ip' : `192.0.2.${index}`;
        const response = await submit(`${spoofedPrefix}, 198.51.100.10`);
        assert.equal(response.status, 201);
      }

      const spoofedRetry = await submit('203.0.113.200, 198.51.100.10');
      assert.equal(spoofedRetry.status, 429);

      const differentClient = await submit('198.51.100.20');
      assert.equal(differentClient.status, 201);
      assert.equal(writes, 6);
    } finally {
      await closeServer(server);
    }
  });

  it('accepts POST without cookies or CSRF and returns the established saved response envelope', async () => {
    const saved: Array<Parameters<ContactRepository['create']>[0]> = [];
    const repository: ContactRepository = {
      async create(input) {
        saved.push(input);
        return { id: input.enquiryId, createdAt: input.now, duplicate: false };
      },
    };
    const { server, baseUrl } = startApp(repository);
    try {
      const response = await fetch(`${baseUrl}/contact`, {
        method: 'POST',
        headers: {
          Origin: 'http://localhost:3000',
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(validBody),
      });
      assert.equal(response.status, 201);
      assert.equal(response.headers.get('set-cookie'), null);
      assert.deepEqual(await response.json(), {
        success: true,
        data: { enquiryId: saved[0]?.enquiryId, submittedAt: saved[0]?.now.toISOString() },
      });
      assert.equal(saved.length, 1);
      assert.equal(saved[0]?.enquiry.email, 'customer@example.test');
    } finally {
      server.close();
    }
  });

  it('allows the Idempotency-Key preflight header required by the browser', async () => {
    const { server, baseUrl } = startApp({
      async create() { throw new Error('preflight must not call persistence'); },
    });
    try {
      const response = await fetch(`${baseUrl}/contact`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'http://localhost:3000',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'content-type,idempotency-key',
        },
      });
      assert.equal(response.status, 204);
      assert.match(response.headers.get('access-control-allow-headers') ?? '', /idempotency-key/i);
    } finally {
      server.close();
    }
  });

  it('rejects invalid input and honeypot submissions before persistence', async () => {
    let writes = 0;
    const repository: ContactRepository = {
      async create(input) {
        writes += 1;
        return { id: input.enquiryId, createdAt: input.now, duplicate: false };
      },
    };
    const { server, baseUrl } = startApp(repository);
    try {
      for (const body of [{ ...validBody, email: 'invalid' }, { ...validBody, website: 'spam' }]) {
        const response = await fetch(`${baseUrl}/contact`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
          body: JSON.stringify(body),
        });
        assert.equal(response.ok, false);
      }
      assert.equal(writes, 0);
    } finally {
      server.close();
    }
  });

  it('rejects malformed JSON, missing fields, wrong types, invalid service and extra properties safely', async () => {
    let writes = 0;
    const cases: Array<{ body: string; expectedMessage: string }> = [
      { body: '{invalid json', expectedMessage: 'Invalid request body' },
      { body: JSON.stringify((({ name: _name, ...body }) => body)(validBody)), expectedMessage: 'Request validation failed' },
      { body: JSON.stringify({ ...validBody, phone: 1234567 }), expectedMessage: 'Request validation failed' },
      { body: JSON.stringify({ ...validBody, email: 'invalid' }), expectedMessage: 'Request validation failed' },
      { body: JSON.stringify({ ...validBody, service: 'Unlisted service' }), expectedMessage: 'Request validation failed' },
      { body: JSON.stringify({ ...validBody, name: 'A' }), expectedMessage: 'Request validation failed' },
      { body: JSON.stringify({ ...validBody, message: 'Too short' }), expectedMessage: 'Request validation failed' },
      { body: JSON.stringify({ ...validBody, unexpected: 'extra field' }), expectedMessage: 'Request validation failed' },
    ];
    for (const item of cases) {
      const { server, baseUrl } = startApp({
        async create(input) {
          writes += 1;
          return { id: input.enquiryId, createdAt: input.now, duplicate: false };
        },
      });
      try {
        const response = await fetch(`${baseUrl}/contact`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
          body: item.body,
        });
        assert.equal(response.status, 400);
        const payload = await response.json();
        assert.equal(payload.success, false);
        assert.equal(payload.error.message, item.expectedMessage);
        if (item.expectedMessage === 'Request validation failed') assert.ok(Array.isArray(payload.error.details));
      } finally {
        server.close();
      }
    }
    assert.equal(writes, 0);
  });

  it('requires a well-formed idempotency key without calling persistence', async () => {
    let writes = 0;
    const { server, baseUrl } = startApp({
      async create(input) {
        writes += 1;
        return { id: input.enquiryId, createdAt: input.now, duplicate: false };
      },
    });
    try {
      for (const key of [null, 'not-a-uuid']) {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (key !== null) headers['Idempotency-Key'] = key;
        const response = await fetch(`${baseUrl}/contact`, {
          method: 'POST',
          headers,
          body: JSON.stringify(validBody),
        });
        assert.equal(response.status, 400);
        assert.deepEqual(await response.json(), {
          success: false,
          error: { message: 'A valid Idempotency-Key is required.' },
        });
      }
      assert.equal(writes, 0);
    } finally {
      server.close();
    }
  });

  it('rejects a disallowed origin before contact persistence', async () => {
    let writes = 0;
    const { server, baseUrl } = startApp({
      async create(input) {
        writes += 1;
        return { id: input.enquiryId, createdAt: input.now, duplicate: false };
      },
    });
    try {
      const response = await fetch(`${baseUrl}/contact`, {
        method: 'POST',
        headers: {
          Origin: 'https://unapproved.example.test',
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(validBody),
      });
      assert.equal(response.status, 403);
      assert.equal(response.headers.get('access-control-allow-origin'), null);
      assert.equal(writes, 0);
    } finally {
      server.close();
    }
  });

  it('returns field details for the frontend payload previously accepted with invalid name and message lengths', async () => {
    let writes = 0;
    const { server, baseUrl } = startApp({
      async create() {
        writes += 1;
        throw new Error('invalid payload must not reach persistence');
      },
    });
    try {
      const response = await fetch(`${baseUrl}/contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({
          name: 'A',
          email: 'customer@example.test',
          service: 'Web Development',
          message: 'Short',
        }),
      });
      assert.equal(response.status, 400);
      const payload = await response.json();
      assert.equal(payload.success, false);
      assert.equal(payload.error.message, 'Request validation failed');
      assert.ok(payload.error.details.some((issue: { path: string }) => issue.path === 'name'));
      assert.ok(payload.error.details.some((issue: { path: string }) => issue.path === 'message'));
      assert.equal(writes, 0);
    } finally {
      server.close();
    }
  });

  it('logs only safe HTTP diagnostics and preserves the generic 500 response when persistence fails', async () => {
    const rawError = 'PRIVATE_DATABASE_ERROR_MESSAGE';
    const privateEmail = 'private-customer@example.test';
    const privateEnquiry = 'PRIVATE_ENQUIRY_CONTENT';
    const repository: ContactRepository = { async create() { throw new Error(rawError); } };
    const { server, baseUrl } = startApp(repository);
    const originalError = console.error;
    const logs: string[] = [];
    console.error = (...args: unknown[]) => logs.push(args.map(String).join(' '));
    try {
      const response = await fetch(`${baseUrl}/contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({ ...validBody, email: privateEmail, message: privateEnquiry }),
      });
      assert.equal(response.status, 500);
      assert.deepEqual(await response.json(), { success: false, error: { message: 'Internal server error' } });
      assert.ok(logs.some((line) => line.includes('POST') && line.includes('/api/v1/contact/') && line.includes('HTTP_INTERNAL_FAILED')), logs.join('\n'));
      assert.equal(logs.join('\n').includes(rawError), false);
      assert.equal(logs.join('\n').includes(privateEmail), false);
      assert.equal(logs.join('\n').includes(privateEnquiry), false);
    } finally {
      console.error = originalError;
      server.close();
    }
  });
});
