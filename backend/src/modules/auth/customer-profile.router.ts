import { Router, type RequestHandler } from 'express';
import * as z from 'zod';
import { validateBody, type ValidatedRequest } from '../../middleware/validate.js';
import { AuthError, AuthService } from './auth.service.js';
import { requireAuthenticated, requireCsrfToken } from './auth.middleware.js';
import { CustomerProfileService } from './customer-profile.service.js';

const updateProfileSchema = z.object({
  displayName: z.string().trim().min(2).max(120),
}).strict();

const requireCustomerAccount: RequestHandler = (request, _response, next) => {
  if (!request.auth) {
    next(new AuthError(401, 'Authentication required'));
    return;
  }
  if (request.auth.session.user.roleCode !== 'CUSTOMER') {
    next(new AuthError(403, 'Customer account required'));
    return;
  }
  next();
};

export function createCustomerProfileRouter(
  authService: AuthService,
  profileService: CustomerProfileService,
) {
  const router = Router();

  router.get('/profile', requireAuthenticated(authService), requireCustomerAccount, async (request, response) => {
    const auth = request.auth;
    if (!auth) throw new Error('Authentication middleware did not attach a session.');
    const profile = await profileService.getProfile(auth.session.userId);
    if (!profile) throw new AuthError(404, 'Customer profile not found');
    response.setHeader('Cache-Control', 'no-store');
    response.status(200).json({ success: true, data: { profile } });
  });

  router.patch(
    '/profile',
    requireAuthenticated(authService),
    requireCustomerAccount,
    requireCsrfToken(authService),
    validateBody(updateProfileSchema),
    async (request, response) => {
      const auth = request.auth;
      if (!auth) throw new Error('Authentication middleware did not attach a session.');
      const { displayName } = (request as ValidatedRequest<typeof updateProfileSchema>).body;
      const profile = await profileService.updateDisplayName(auth.session.userId, displayName);
      if (!profile) throw new AuthError(404, 'Customer profile not found');
      response.setHeader('Cache-Control', 'no-store');
      response.status(200).json({ success: true, data: { profile } });
    },
  );

  return router;
}
