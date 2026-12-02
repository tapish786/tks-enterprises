export const DIAGNOSTIC_CATEGORIES = [
  'OUTBOX_DECRYPTION_FAILED',
  'OUTBOX_VALIDATION_FAILED',
  'SMTP_AUTH_FAILED',
  'SMTP_CONNECTION_FAILED',
  'SMTP_TLS_FAILED',
  'SMTP_PROVIDER_REJECTED',
  'SMTP_UNKNOWN_FAILED',
  'OUTBOX_STATUS_UPDATE_FAILED',
  'OUTBOX_POLL_FAILED',
  'OUTBOX_POLL_CONNECTION_FAILED',
  'OUTBOX_POLL_QUERY_FAILED',
  'OUTBOX_POLL_UNKNOWN_FAILED',
  'HTTP_AUTHENTICATION_FAILED',
  'HTTP_AUTHORIZATION_FAILED',
  'HTTP_REQUEST_INVALID',
  'HTTP_NOT_FOUND',
  'HTTP_CONFLICT',
  'HTTP_RATE_LIMITED',
  'HTTP_DATABASE_FAILED',
  'HTTP_INTERNAL_FAILED',
  'HTTP_CLIENT_FAILED',
] as const;

export type DiagnosticCategory = typeof DIAGNOSTIC_CATEGORIES[number];

/** Logs only the supplied allowlisted category and optional opaque correlation ID. */
export function logSafeDiagnostic(
  event: string,
  category: DiagnosticCategory,
  context?: { method?: string; route?: string; correlationId?: string },
): void {
  console.error(event, ...(context?.method ? [context.method] : []), ...(context?.route ? [context.route] : []),
    ...(context?.correlationId ? [context.correlationId] : []), category);
}
