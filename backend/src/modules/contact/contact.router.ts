import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { validateBody, type ValidatedRequest } from '../../middleware/validate.js';
import { contactSchema } from './contact.schema.js';
import { ContactService } from './contact.service.js';

const CONTACT_RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;

export function getContactRateLimitPolicy(environment: string | undefined) {
  const development = environment === 'development';
  return {
    windowMs: CONTACT_RATE_LIMIT_WINDOW_MS,
    limit: development ? 20 : 5,
    message: development
      ? 'Too many test enquiries. Please wait before trying again.'
      : 'Too many enquiries. Please try again later.',
  } as const;
}

export function createContactRouter(service: ContactService, environment = process.env.NODE_ENV) {
  const router = Router();
  const policy = getContactRateLimitPolicy(environment);
  const contactRateLimit = rateLimit({
    windowMs: policy.windowMs,
    limit: policy.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_request, response) => response.status(429).json({
      success: false,
      error: { message: policy.message },
    }),
  });
  router.post('/', contactRateLimit, validateBody(contactSchema), async (request, response) => {
    const body = (request as ValidatedRequest<typeof contactSchema>).body;
    if (body.website?.trim()) {
      response.status(400).json({ success: false, error: { message: 'Unable to process this enquiry.' } });
      return;
    }
    const key = request.get('Idempotency-Key');
    if (!key || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)) {
      response.status(400).json({ success: false, error: { message: 'A valid Idempotency-Key is required.' } });
      return;
    }
    const enquiry = {
      name: body.name,
      email: body.email,
      ...(body.phone === undefined ? {} : { phone: body.phone }),
      service: body.service,
      message: body.message,
    };
    const result = await service.submit(enquiry, key);
    response.status(result.duplicate ? 200 : 201).json({
      success: true,
      data: { enquiryId: result.id, submittedAt: result.createdAt.toISOString() },
    });
  });
  return router;
}
