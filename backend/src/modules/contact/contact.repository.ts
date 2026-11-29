import type { PrismaClient } from '../../generated/prisma/client.js';
import { ContactSubmissionConflictError, type ContactRepository } from './contact.service.js';

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

export class PrismaContactRepository implements ContactRepository {
  constructor(private readonly getClient: () => PrismaClient) {}

  async create(input: Parameters<ContactRepository['create']>[0]) {
    const prisma = this.getClient();
    try {
      return await prisma.$transaction(async (transaction) => {
        const enquiry = await transaction.contactEnquiry.create({
          data: {
            id: input.enquiryId,
            name: input.enquiry.name,
            email: input.enquiry.email,
            ...(input.enquiry.phone === undefined ? {} : { phone: input.enquiry.phone }),
            service: input.enquiry.service,
            message: input.enquiry.message,
            idempotencyKey: input.idempotencyKey,
            requestHash: input.requestHash,
            createdAt: input.now,
          },
          select: { id: true, createdAt: true },
        });
        await transaction.emailOutbox.create({
          data: {
            kind: 'CONTACT_NOTIFICATION',
            recipient: input.recipient,
            encryptedData: input.encryptedNotification,
            idempotencyKey: input.outboxIdempotencyKey,
            enquiryId: enquiry.id,
            createdAt: input.now,
          },
        });
        return { ...enquiry, duplicate: false };
      });
    } catch (error) {
      if (!isUniqueConstraintError(error)) throw error;
      const existing = await prisma.contactEnquiry.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        select: { id: true, createdAt: true, requestHash: true },
      });
      if (!existing || existing.requestHash !== input.requestHash) throw new ContactSubmissionConflictError();
      return { id: existing.id, createdAt: existing.createdAt, duplicate: true };
    }
  }
}
