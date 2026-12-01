import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toContactRequest, validateContactForm } from '../lib/contact-validation.ts';
import { releaseContactSubmission, tryAcquireContactSubmission } from '../lib/contact-submission.ts';

const validValues = {
  fullName: 'Customer Name',
  email: 'customer@example.test',
  phone: '',
  service: 'Web Development',
  details: 'Please contact me about a new website project.',
};

test('rejects the short name and message lengths that previously passed client validation', () => {
  const errors = validateContactForm({
    fullName: 'A',
    email: 'customer@example.test',
    phone: '',
    service: 'Web Development',
    details: 'Short',
  });

  assert.match(errors.fullName, /at least 2 characters/);
  assert.match(errors.details, /at least 10 characters/);
});

test('accepts valid values within the backend contact schema limits', () => {
  const errors = validateContactForm({ ...validValues, phone: '1234567' });

  assert.deepEqual(Object.values(errors).filter(Boolean), []);
});

test('covers backend constraints for required fields, enum values, and maximum lengths', () => {
  const cases = [
    [{ ...validValues, fullName: '' }, 'fullName'],
    [{ ...validValues, fullName: 'A' }, 'fullName'],
    [{ ...validValues, fullName: 'N'.repeat(81) }, 'fullName'],
    [{ ...validValues, email: 'not-an-email' }, 'email'],
    [{ ...validValues, email: `a${'x'.repeat(320)}@example.test` }, 'email'],
    [{ ...validValues, phone: '1'.repeat(41) }, 'phone'],
    [{ ...validValues, service: '' }, 'service'],
    [{ ...validValues, service: 'Unlisted service' }, 'service'],
    [{ ...validValues, details: 'x'.repeat(2001) }, 'details'],
  ];

  for (const [values, field] of cases) {
    assert.ok(validateContactForm(values)[field], `expected ${field} to be rejected`);
  }
});

test('allows an empty optional phone and treats whitespace-only required values as empty', () => {
  assert.equal(validateContactForm(validValues).phone, '');
  const errors = validateContactForm({
    ...validValues,
    fullName: '   ',
    email: '   ',
    phone: '   ',
    service: '   ',
    details: '   ',
  });
  for (const field of ['fullName', 'email', 'service', 'details']) assert.ok(errors[field]);
  assert.equal(errors.phone, '');
});

test('trims submitted values and omits an empty optional phone', () => {
  const payload = toContactRequest({
    ...validValues,
    fullName: '  Customer Name  ',
    email: '  customer@example.test  ',
    phone: '   ',
    service: ' Web Development ',
    details: '  Please contact me about a new website project.  ',
  }, '');

  assert.deepEqual(payload, {
    name: 'Customer Name',
    email: 'customer@example.test',
    service: 'Web Development',
    message: 'Please contact me about a new website project.',
  });
});

test('maps a filled decoy form field to the backend honeypot field', () => {
  const payload = toContactRequest(validValues, 'automated-form-fill');
  assert.equal(payload.website, 'automated-form-fill');
});

test('synchronous submit lock rejects double clicks until the active request settles', () => {
  const lock = { current: false };
  assert.equal(tryAcquireContactSubmission(lock), true);
  assert.equal(tryAcquireContactSubmission(lock), false);
  releaseContactSubmission(lock);
  assert.equal(tryAcquireContactSubmission(lock), true);
  releaseContactSubmission(lock);
});
