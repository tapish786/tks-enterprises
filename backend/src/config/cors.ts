import cors, { type CorsOptions } from 'cors';

export class CorsOriginError extends Error {
  readonly status = 403;

  constructor() {
    super('Origin is not allowed by CORS policy');
    this.name = 'CorsOriginError';
  }
}

const configuredOrigins = (process.env.CORS_ORIGINS ?? '')
  .split(',')
  .map((origin) => origin.trim())
  .filter((origin) => origin.length > 0);

const allowedOrigins = new Set(configuredOrigins);

if (process.env.NODE_ENV !== 'production') {
  allowedOrigins.add('http://localhost:3000');
}

const corsOptions: CorsOptions = {
  origin(origin, callback) {
    // Requests without Origin are commonly server-to-server or health checks.
    if (origin === undefined || allowedOrigins.has(origin)) {
      callback(null, true);
      return;
    }

    callback(new CorsOriginError());
  },
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-CSRF-Token', 'Idempotency-Key'],
  credentials: true,
  optionsSuccessStatus: 204,
  maxAge: 600,
};

export const corsMiddleware = cors(corsOptions);
