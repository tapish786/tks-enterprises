import type { Request, RequestHandler } from 'express';
import { readSessionCookie, serializeClearedSessionCookie } from './auth.crypto.js';
import { AuthError, AuthService } from './auth.service.js';
import type { AuthenticatedSession } from './auth.types.js';

declare global {
  namespace Express {
    interface Request {
      auth?: AuthenticatedSession;
    }
  }
}

export function requireAuthenticated(authService: AuthService): RequestHandler {
  return async (request, response, next) => {
    const token = readSessionCookie(request.headers.cookie);
    if (!token) {
      response.setHeader('Set-Cookie', serializeClearedSessionCookie());
      next(new AuthError(401, 'Authentication required'));
      return;
    }

    const auth = await authService.authenticate(token);
    if (!auth) {
      response.setHeader('Set-Cookie', serializeClearedSessionCookie());
      next(new AuthError(401, 'Authentication required'));
      return;
    }

    request.auth = auth;
    next();
  };
}

export function requireCsrfToken(authService: AuthService): RequestHandler {
  return (request, _response, next) => {
    const auth = request.auth;
    const csrfToken = request.get('X-CSRF-Token');
    if (
      !auth ||
      !csrfToken ||
      !authService.verifyCsrfToken(auth, csrfToken)
    ) {
      next(new AuthError(403, 'Invalid CSRF token'));
      return;
    }

    next();
  };
}

export function requirePermissions(...requiredPermissions: string[]): RequestHandler {
  if (requiredPermissions.length === 0 || requiredPermissions.some((permission) => permission.trim() === '')) {
    throw new Error('requirePermissions needs one or more non-empty permission codes.');
  }

  return (request: Request, _response, next) => {
    const userPermissions = request.auth?.session.user.permissions ?? [];
    const permitted = requiredPermissions.every((permission) => userPermissions.includes(permission));
    if (!permitted) {
      next(new AuthError(request.auth ? 403 : 401, request.auth ? 'Insufficient permissions' : 'Authentication required'));
      return;
    }
    next();
  };
}
