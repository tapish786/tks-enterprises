import { rateLimit, type Store } from 'express-rate-limit';
import type { RequestHandler } from 'express';

const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_LIMIT = 100;
const MAX_TIMER_MS = 2_147_483_647;

function readPositiveInteger(
  name: string,
  value: string | undefined,
  defaultValue: number,
  maximum = Number.MAX_SAFE_INTEGER,
): number {
  if (value === undefined) return defaultValue;

  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new Error(`${name} must be a positive integer no greater than ${maximum}`);
  }

  return parsed;
}

const windowMs = readPositiveInteger(
  'API_RATE_LIMIT_WINDOW_MS',
  process.env.API_RATE_LIMIT_WINDOW_MS,
  DEFAULT_WINDOW_MS,
  MAX_TIMER_MS,
);
const limit = readPositiveInteger(
  'API_RATE_LIMIT_MAX',
  process.env.API_RATE_LIMIT_MAX,
  DEFAULT_LIMIT,
);

/**
 * The default express-rate-limit MemoryStore is local to this Node.js process.
 * Pass a compatible shared Store (such as a Redis store) when deploying multiple
 * instances; this factory is the integration point for that future configuration.
 */
export function createApiRateLimiter(store?: Store): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    skip: (request) => request.path === '/health',
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    ...(store === undefined ? {} : { store }),
    handler: (_request, response, _next, options) => {
      response.status(options.statusCode).json({
        success: false,
        error: { message: 'Too many requests. Please try again later.' },
      });
    },
  });
}
