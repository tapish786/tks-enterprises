import express, { type ErrorRequestHandler, type Request, type RequestHandler } from 'express';
import helmet from 'helmet';
import { logSafeDiagnostic, type DiagnosticCategory } from './diagnostics.js';
import { CorsOriginError, corsMiddleware } from './config/cors.js';
import { createApiRateLimiter } from './config/rateLimit.js';
import { getPrismaClient } from './database/prisma.js';
import { createAuthRouter } from './modules/auth/auth.router.js';
import { PrismaAuthRepository } from './modules/auth/auth.repository.js';
import { AuthError, AuthService, type AuthServiceOptions } from './modules/auth/auth.service.js';
import type { AuthRepository } from './modules/auth/auth.types.js';
import { PrismaInvitationRepository, type InvitationRepository } from './modules/auth/invitation.repository.js';
import { InvitationService } from './modules/auth/invitation.service.js';
import { PrismaRoleAdminRepository } from './modules/auth/role-admin.repository.js';
import { createRoleAdminRouter } from './modules/auth/role-admin.router.js';
import type { RoleAdminRepository } from './modules/auth/role-admin.repository.js';
import { RoleAdminConflictError, RoleAdminDeniedError } from './modules/auth/role-admin.errors.js';
import { RegistrationVerificationError } from './modules/auth/registration.service.js';
import { PrismaRegistrationRepository } from './modules/auth/registration.repository.js';
import { createRegistrationRouter } from './modules/auth/registration.router.js';
import type { RegistrationRepository } from './modules/auth/registration.service.js';
import { RegistrationService } from './modules/auth/registration.service.js';
import { createCustomerProfileRouter } from './modules/auth/customer-profile.router.js';
import { PrismaCustomerProfileRepository } from './modules/auth/customer-profile.repository.js';
import type { CustomerProfileRepository } from './modules/auth/customer-profile.service.js';
import { CustomerProfileService } from './modules/auth/customer-profile.service.js';
import { createContactRouter } from './modules/contact/contact.router.js';
import { PrismaContactRepository } from './modules/contact/contact.repository.js';
import { ContactSubmissionConflictError, ContactService, type ContactRepository } from './modules/contact/contact.service.js';

interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: {
    message: string;
  };
}

const notFoundHandler: RequestHandler = (_request, response) => {
  const body: ApiResponse<never> = {
    success: false,
    error: { message: 'Resource not found' },
  };

  response.status(404).json(body);
};

const errorHandler: ErrorRequestHandler = (error: unknown, request, response, _next) => {
  const statusCode = getErrorStatus(error);
  const message =
    error instanceof AuthError || error instanceof CorsOriginError || error instanceof RoleAdminConflictError || error instanceof RoleAdminDeniedError || error instanceof ContactSubmissionConflictError || error instanceof RegistrationVerificationError
      ? error.message
      : statusCode === 500
        ? 'Internal server error'
        : 'Invalid request body';

  if (statusCode === 500) {
    logSafeDiagnostic('Unhandled request error', getHttpDiagnosticCategory(error, statusCode), {
      method: getSafeMethod(request.method),
      route: getSafeRouteTemplate(request),
    });
  }

  const body: ApiResponse<never> = {
    success: false,
    error: { message },
  };

  response.status(statusCode).json(body);
};

const HTTP_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
const DATABASE_ERROR_CODES = new Set(['P1000', 'P1001', 'P2021', 'P2022', 'P2002', 'P2003', 'P2034']);

function getSafeMethod(method: string): string {
  const normalized = method.toUpperCase();
  return HTTP_METHODS.has(normalized) ? normalized : 'OTHER';
}

function getSafeRouteTemplate(request: Request): string {
  const method = request.method.toUpperCase();
  const path = request.path;
  const routeTemplates: Array<{ method: string; pattern: RegExp; template: string }> = [
    { method: 'GET', pattern: /^\/api\/v1\/health\/?$/, template: '/api/v1/health' },
    { method: 'POST', pattern: /^\/api\/v1\/auth\/login\/?$/, template: '/api/v1/auth/login' },
    { method: 'POST', pattern: /^\/api\/v1\/auth\/invitations\/accept\/?$/, template: '/api/v1/auth/invitations/accept' },
    { method: 'GET', pattern: /^\/api\/v1\/auth\/me\/?$/, template: '/api/v1/auth/me' },
    { method: 'POST', pattern: /^\/api\/v1\/auth\/logout\/?$/, template: '/api/v1/auth/logout' },
    { method: 'PATCH', pattern: /^\/api\/v1\/customer\/profile\/?$/, template: '/api/v1/customer/profile' },
    { method: 'POST', pattern: /^\/api\/v1\/customer\/password\/?$/, template: '/api/v1/customer/password' },
    { method: 'POST', pattern: /^\/api\/v1\/customer\/deletion-request\/?$/, template: '/api/v1/customer/deletion-request' },
    { method: 'POST', pattern: /^\/api\/v1\/auth\/register\/?$/, template: '/api/v1/auth/register' },
    { method: 'POST', pattern: /^\/api\/v1\/auth\/verify-email\/?$/, template: '/api/v1/auth/verify-email' },
    { method: 'POST', pattern: /^\/api\/v1\/auth\/resend-verification\/?$/, template: '/api/v1/auth/resend-verification' },
    { method: 'POST', pattern: /^\/api\/v1\/contact\/?$/, template: '/api/v1/contact/' },
    { method: 'PUT', pattern: /^\/api\/v1\/admin\/users\/[^/]+\/role\/?$/, template: '/api/v1/admin/users/:userId/role' },
    { method: 'PUT', pattern: /^\/api\/v1\/admin\/roles\/[^/]+\/permissions\/?$/, template: '/api/v1/admin/roles/:roleCode/permissions' },
  ];
  const match = routeTemplates.find((route) => route.method === method && route.pattern.test(path));
  return match?.template ?? 'unmatched';
}

function getHttpDiagnosticCategory(error: unknown, statusCode: number): DiagnosticCategory {
  if (statusCode === 500 && typeof error === 'object' && error !== null && 'code' in error) {
    const code = error.code;
    if (typeof code === 'string' && DATABASE_ERROR_CODES.has(code)) return 'HTTP_DATABASE_FAILED';
  }
  if (statusCode === 401) return 'HTTP_AUTHENTICATION_FAILED';
  if (statusCode === 403) return 'HTTP_AUTHORIZATION_FAILED';
  if (statusCode === 400) return 'HTTP_REQUEST_INVALID';
  if (statusCode === 404) return 'HTTP_NOT_FOUND';
  if (statusCode === 409) return 'HTTP_CONFLICT';
  if (statusCode === 429) return 'HTTP_RATE_LIMITED';
  if (statusCode >= 400 && statusCode < 500) return 'HTTP_CLIENT_FAILED';
  return 'HTTP_INTERNAL_FAILED';
}

function getErrorStatus(error: unknown): number {
  if (error instanceof CorsOriginError) {
    return error.status;
  }
  if (error instanceof RoleAdminConflictError) return 409;
  if (error instanceof RoleAdminDeniedError) return 403;

  if (
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    typeof error.status === 'number' &&
    error.status >= 400 &&
    error.status < 600
  ) {
    return error.status;
  }

  return 500;
}

export interface AppOptions {
  authRepository?: AuthRepository;
  invitationRepository?: InvitationRepository;
  roleAdminRepository?: RoleAdminRepository;
  contactRepository?: ContactRepository;
  registrationRepository?: RegistrationRepository;
  customerProfileRepository?: CustomerProfileRepository;
  authServiceOptions?: AuthServiceOptions;
}

export function createApp(options: AppOptions = {}) {
  const app = express();
  // Render's public web-service proxy is the single trusted hop to this app.
  // Keep this numeric (not `true`) so client-supplied forwarded headers cannot
  // override the address Render appends for the originating client.
  app.set('trust proxy', 1);
  const repository = options.authRepository ?? new PrismaAuthRepository(getPrismaClient);
  const authService = new AuthService(repository, options.authServiceOptions);
  const invitationRepository = options.invitationRepository ?? new PrismaInvitationRepository(getPrismaClient);
  const invitationService = new InvitationService(invitationRepository, {
    ...(options.authServiceOptions?.csrfSecret === undefined ? {} : { csrfSecret: options.authServiceOptions.csrfSecret }),
  });
  const contactService = new ContactService(options.contactRepository ?? new PrismaContactRepository(getPrismaClient));
  const registrationService = new RegistrationService(options.registrationRepository ?? new PrismaRegistrationRepository(getPrismaClient));
  const customerProfileService = new CustomerProfileService(
    options.customerProfileRepository ?? new PrismaCustomerProfileRepository(getPrismaClient),
  );

  app.use(helmet());
  app.use(corsMiddleware);
  // Mounted under /api/v1 so unrelated paths are not counted. Health checks are
  // skipped inside the limiter so monitoring does not consume the API quota.
  app.use('/api/v1', createApiRateLimiter());
  app.use(express.json({ limit: '32kb' }));
  app.use(express.urlencoded({ extended: true, limit: '32kb' }));

  app.get('/api/v1/health', (_request, response) => {
    const body: ApiResponse<{ status: string }> = {
      success: true,
      data: { status: 'ok' },
    };

    response.status(200).json(body);
  });

  app.use('/api/v1/auth', createAuthRouter(authService, invitationService));
  app.use('/api/v1/auth', createRegistrationRouter(registrationService));
  app.use('/api/v1/customer', createCustomerProfileRouter(authService, customerProfileService));
  app.use('/api/v1/contact', createContactRouter(contactService));
  app.use('/api/v1/admin', createRoleAdminRouter(
    authService,
    options.roleAdminRepository ?? new PrismaRoleAdminRepository(getPrismaClient),
  ));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

const app = createApp();
export default app;
