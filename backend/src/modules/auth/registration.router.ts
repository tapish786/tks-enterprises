import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { validateBody, type ValidatedRequest } from '../../middleware/validate.js';
import { registerSchema, resendVerificationSchema, verifyEmailSchema } from './registration.schema.js';
import { RegistrationService } from './registration.service.js';

function makeLimiter(windowMs: number, limit: number, message: string) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_request, response) => response.status(429).json({ success: false, error: { message } }),
  });
}

const registerLimiter = makeLimiter(60 * 60 * 1000, 5, 'Too many registration attempts. Please try again later.');
const verifyLimiter = makeLimiter(15 * 60 * 1000, 15, 'Too many verification attempts. Please try again later.');
const resendLimiter = makeLimiter(15 * 60 * 1000, 10, 'Too many resend requests. Please try again later.');

export function createRegistrationRouter(service: RegistrationService) {
  const router = Router();
  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.post('/register', registerLimiter, validateBody(registerSchema), async (request, response) => {
    const input = (request as ValidatedRequest<typeof registerSchema>).body;
    const result = await service.register(input);
    response.status(202).json({ success: true, data: result });
  });

  router.post('/verify-email', verifyLimiter, validateBody(verifyEmailSchema), async (request, response) => {
    const input = (request as ValidatedRequest<typeof verifyEmailSchema>).body;
    const result = await service.verify(input);
    response.status(200).json({ success: true, data: result });
  });

  router.post('/resend-verification', resendLimiter, validateBody(resendVerificationSchema), async (request, response) => {
    const { email } = (request as ValidatedRequest<typeof resendVerificationSchema>).body;
    const result = await service.resend(email);
    response.status(202).json({ success: true, data: result });
  });

  return router;
}
