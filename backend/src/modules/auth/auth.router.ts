import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { serializeClearedSessionCookie, serializeSessionCookie } from './auth.crypto.js';
import { requireAuthenticated, requireCsrfToken } from './auth.middleware.js';
import { loginSchema } from './auth.schema.js';
import { AuthService } from './auth.service.js';
import { acceptInvitationSchema } from './invitation.schema.js';
import { InvitationService } from './invitation.service.js';
import { validateBody, type ValidatedRequest } from '../../middleware/validate.js';

const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_request, response) => {
    response.status(429).json({
      success: false,
      error: { message: 'Too many login attempts. Please try again later.' },
    });
  },
});

const invitationRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_request, response) => {
    response.status(429).json({
      success: false,
      error: { message: 'Too many invitation attempts. Please try again later.' },
    });
  },
});

export function createAuthRouter(authService: AuthService, invitationService: InvitationService) {
  const router = Router();
  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.post('/login', loginRateLimit, validateBody(loginSchema), async (request, response) => {
    const { email, password } = (request as ValidatedRequest<typeof loginSchema>).body;
    const result = await authService.login(email, password);
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Set-Cookie', serializeSessionCookie(result.sessionToken));
    response.status(200).json({
      success: true,
      data: {
        user: result.user,
        csrfToken: result.csrfToken,
      },
    });
  });

  router.post(
    '/invitations/accept',
    invitationRateLimit,
    validateBody(acceptInvitationSchema),
    async (request, response) => {
      const { token, password } = (request as ValidatedRequest<typeof acceptInvitationSchema>).body;
      const result = await invitationService.accept(token, password);
      response.setHeader('Set-Cookie', serializeSessionCookie(result.sessionToken));
      response.status(200).json({
        success: true,
        data: { user: result.user, csrfToken: result.csrfToken },
      });
    },
  );

  router.get('/me', requireAuthenticated(authService), (request, response) => {
    const auth = request.auth;
    if (!auth) throw new Error('Authentication middleware did not attach a session.');
    response.setHeader('Cache-Control', 'no-store');
    response.status(200).json({
      success: true,
      data: {
        user: authService.publicUser(auth),
        csrfToken: authService.csrfToken(auth),
      },
    });
  });

  router.post(
    '/logout',
    requireAuthenticated(authService),
    requireCsrfToken(authService),
    async (request, response) => {
      const auth = request.auth;
      if (!auth) throw new Error('Authentication middleware did not attach a session.');
      await authService.logout(auth);
      response.setHeader('Cache-Control', 'no-store');
      response.setHeader('Set-Cookie', serializeClearedSessionCookie());
      response.status(200).json({ success: true, data: { loggedOut: true } });
    },
  );

  return router;
}
