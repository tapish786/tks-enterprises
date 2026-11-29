import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { submitContactEnquiry } from '../lib/contact-client.ts';

process.env.NEXT_PUBLIC_API_URL = 'https://api.example.test/api/v1/';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('public contact POST uses the contact endpoint without authentication and validates the saved response', async () => {
  let request;
  globalThis.fetch = async (url, init) => {
    request = { url: String(url), init };
    return new Response(JSON.stringify({
      success: true,
      data: { enquiryId: 'enquiry-1', submittedAt: '2026-11-28T00:00:00.000Z' },
    }), { status: 201, headers: { 'Content-Type': 'application/json' } });
  };

  const result = await submitContactEnquiry({
    name: 'Customer',
    email: 'customer@example.test',
    service: 'Other',
    message: 'A valid project enquiry message.',
  }, '00000000-0000-4000-8000-000000000001');

  assert.equal(request.url, 'https://api.example.test/api/v1/contact');
  assert.equal(request.init.method, 'POST');
  assert.equal(request.init.credentials, 'omit');
  assert.equal(request.init.cache, 'no-store');
  assert.equal(request.init.headers['Idempotency-Key'], '00000000-0000-4000-8000-000000000001');
  assert.deepEqual(result, { enquiryId: 'enquiry-1', submittedAt: '2026-11-28T00:00:00.000Z' });
});

test('contact failures use contact-specific messaging and never imply a saved enquiry', async () => {
  globalThis.fetch = async () => { throw new TypeError('blocked by CORS'); };
  await assert.rejects(
    submitContactEnquiry({ name: 'Customer', email: 'customer@example.test', service: 'Other', message: 'A valid project enquiry message.' }, 'key'),
    /Unable to reach the contact service/,
  );

  globalThis.fetch = async () => new Response(JSON.stringify({
    success: false,
    error: { message: 'Internal server error' },
  }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  await assert.rejects(
    submitContactEnquiry({ name: 'Customer', email: 'customer@example.test', service: 'Other', message: 'A valid project enquiry message.' }, 'key'),
    /Internal server error/,
  );
});

test('contact client turns backend field validation details into useful form errors', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    success: false,
    error: {
      message: 'Request validation failed',
      details: [
        { path: 'name', message: 'Too small: expected string to have >=2 characters' },
        { path: 'message', message: 'Too small: expected string to have >=10 characters' },
        { path: 'internal.secret', message: 'should not be exposed' },
      ],
    },
  }), { status: 400, headers: { 'Content-Type': 'application/json' } });

  await assert.rejects(
    submitContactEnquiry({ name: 'A', email: 'customer@example.test', service: 'Web Development', message: 'Short' }, 'key'),
    (error) => {
      assert.match(error.message, /Full name:/);
      assert.match(error.message, /Project details:/);
      assert.doesNotMatch(error.message, /internal\.secret|should not be exposed/);
      return true;
    },
  );
});

test('contact 429 response shows a friendly retry time from Retry-After', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    success: false,
    error: { message: 'Too many enquiries. Please try again later.' },
  }), {
    status: 429,
    headers: { 'Content-Type': 'application/json', 'Retry-After': '125' },
  });

  await assert.rejects(
    submitContactEnquiry({ name: 'Customer', email: 'customer@example.test', service: 'Other', message: 'A valid project enquiry message.' }, 'key'),
    /Please wait about 3 minutes before trying again/,
  );
});

test('contact 429 response stays friendly when Retry-After is absent', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    success: false,
    error: { message: 'Too many requests. Please try again later.' },
  }), { status: 429, headers: { 'Content-Type': 'application/json' } });

  await assert.rejects(
    submitContactEnquiry({ name: 'Customer', email: 'customer@example.test', service: 'Other', message: 'A valid project enquiry message.' }, 'key'),
    /Please wait a little before trying again/,
  );
});

test('contact client reports request timeouts without discarding the retryable request key', async () => {
  let sentSignal;
  globalThis.fetch = async (_url, init) => {
    sentSignal = init.signal;
    throw new DOMException('request timed out', 'TimeoutError');
  };

  await assert.rejects(
    submitContactEnquiry({ name: 'Customer', email: 'customer@example.test', service: 'Other', message: 'A valid project enquiry message.' }, 'retry-key'),
    /request timed out/i,
  );
  assert.ok(sentSignal instanceof AbortSignal);
});

test('contact client rejects malformed response bodies and does not expose unknown error details', async () => {
  globalThis.fetch = async () => new Response('{not json', { status: 500 });
  await assert.rejects(
    submitContactEnquiry({ name: 'Customer', email: 'customer@example.test', service: 'Other', message: 'A valid project enquiry message.' }, 'key'),
    /invalid response/,
  );

  globalThis.fetch = async () => new Response(JSON.stringify({
    success: false,
    error: { message: 'Internal server error', details: 'database password value' },
  }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  await assert.rejects(
    submitContactEnquiry({ name: 'Customer', email: 'customer@example.test', service: 'Other', message: 'A valid project enquiry message.' }, 'key'),
    (error) => {
      assert.equal(error.message, 'Internal server error');
      assert.doesNotMatch(error.message, /database password value/);
      return true;
    },
  );
});
