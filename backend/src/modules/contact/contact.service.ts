import { createHash, randomUUID } from 'node:crypto';
import { encryptOutboxMessage } from '../email/email.crypto.js';

export interface ContactEnquiryInput {
  name: string;
  email: string;
  phone?: string;
  service: string;
  message: string;
}

export interface ContactSubmission {
  id: string;
  createdAt: Date;
  duplicate: boolean;
}

export interface ContactRepository {
  create(input: {
    enquiry: ContactEnquiryInput;
    enquiryId: string;
    idempotencyKey: string;
    requestHash: string;
    outboxIdempotencyKey: string;
    encryptedNotification: string;
    recipient: string;
    now: Date;
  }): Promise<ContactSubmission>;
}

export class ContactSubmissionConflictError extends Error {
  readonly status = 409;

  constructor() {
    super('This submission could not be accepted. Please try again.');
    this.name = 'ContactSubmissionConflictError';
  }
}

export class ContactService {
  constructor(private readonly repository: ContactRepository) {}

  async submit(input: ContactEnquiryInput, idempotencyKey: string, now = new Date()): Promise<ContactSubmission> {
    const requestHash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    const notificationRecipient = process.env.BUSINESS_NOTIFICATION_EMAIL?.trim().toLowerCase();
    if (!notificationRecipient) throw new Error('BUSINESS_NOTIFICATION_EMAIL is not configured.');

    const id = randomUUID();
    const text = [
      'A new contact enquiry was submitted.',
      `Enquiry ID: ${id}`,
      `Submitted: ${now.toISOString()}`,
      `Name: ${input.name}`,
      `Email: ${input.email}`,
      `Phone: ${input.phone ?? 'Not provided'}`,
      `Service: ${input.service}`,
      '',
      'Message:',
      input.message,
    ].join('\n');
    const encryptedNotification = encryptOutboxMessage({
      to: notificationRecipient,
      subject: `New website enquiry (${id})`,
      text,
    });

    return this.repository.create({
      enquiry: input,
      enquiryId: id,
      idempotencyKey,
      requestHash,
      outboxIdempotencyKey: `contact:${id}`,
      encryptedNotification,
      recipient: notificationRecipient,
      now,
    });
  }
}
