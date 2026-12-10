import { Router, type RequestHandler } from 'express';
import * as z from 'zod';
import { validateBody, type ValidatedRequest } from '../../middleware/validate.js';
import { AuthError, AuthService } from './auth.service.js';
import { requireAuthenticated, requireCsrfToken } from './auth.middleware.js';
import { CustomerProfileService } from './customer-profile.service.js';
import { serializeClearedSessionCookie } from './auth.crypto.js';

const updateProfileSchema = z.object({
  displayName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(40).refine((value) => value === '' || /^\+?[0-9\s().-]{5,40}$/.test(value), 'Enter a valid phone number.').nullable().optional(),
  companyName: z.string().trim().max(120).nullable().optional(),
}).strict();
const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(1024),
  newPassword: z.string().min(12).max(1024),
}).strict();
const deletionSchema = z.object({
  currentPassword: z.string().min(1).max(1024),
  confirmation: z.literal('DELETE'),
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
      const input = (request as ValidatedRequest<typeof updateProfileSchema>).body;
      const profile = await profileService.updateProfile(auth.session.userId, {
        displayName,
        ...(input.phone === undefined ? {} : { phone: input.phone?.trim() || null }),
        ...(input.companyName === undefined ? {} : { companyName: input.companyName?.trim() || null }),
      });
      if (!profile) throw new AuthError(404, 'Customer profile not found');
      response.setHeader('Cache-Control', 'no-store');
      response.status(200).json({ success: true, data: { profile } });
    },
  );

  router.post('/password', requireAuthenticated(authService), requireCustomerAccount, requireCsrfToken(authService), validateBody(changePasswordSchema), async (request, response) => {
    const auth = request.auth;
    if (!auth) throw new Error('Authentication middleware did not attach a session.');
    const { currentPassword, newPassword } = (request as ValidatedRequest<typeof changePasswordSchema>).body;
    try {
      await profileService.changePassword(auth.session.userId, currentPassword, newPassword);
    } catch (error) {
      if (error instanceof Error && error.message === 'CURRENT_PASSWORD_INVALID') throw new AuthError(400, 'Current password is incorrect.');
      throw error;
    }
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Set-Cookie', serializeClearedSessionCookie());
    response.status(200).json({ success: true, data: { passwordChanged: true, signedOut: true } });
  });

  router.post('/deletion-request', requireAuthenticated(authService), requireCustomerAccount, requireCsrfToken(authService), validateBody(deletionSchema), async (request, response) => {
    const auth = request.auth;
    if (!auth) throw new Error('Authentication middleware did not attach a session.');
    const { currentPassword } = (request as ValidatedRequest<typeof deletionSchema>).body;
    try {
      const deletionRequest = await profileService.requestDeletion(auth.session.userId, currentPassword);
      response.setHeader('Cache-Control', 'no-store');
      response.status(202).json({ success: true, data: { request: deletionRequest } });
    } catch (error) {
      if (error instanceof Error && error.message === 'CURRENT_PASSWORD_INVALID') throw new AuthError(400, 'Current password is incorrect.');
      throw error;
    }
  });

  return router;
}
