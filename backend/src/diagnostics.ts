export const DIAGNOSTIC_CATEGORIES = [
  'OUTBOX_DECRYPTION_FAILED',
  'OUTBOX_VALIDATION_FAILED',
  'BREVO_AUTH_FAILED',
  'BREVO_AUTHORIZATION_FAILED',
  'BREVO_CONFIGURATION_FAILED',
  'BREVO_CONNECTION_FAILED',
  'BREVO_RATE_LIMITED',
  'BREVO_PROVIDER_FAILED',
  'BREVO_PROVIDER_REJECTED',
  'BREVO_UNKNOWN_FAILED',
  'BREVO_DELIVERY_OUTCOME_UNKNOWN',
  'AUTH_REGISTRATION_OUTBOX_ENQUEUED',
  'AUTH_REGISTRATION_NOT_ENQUEUED',
  'AUTH_RESEND_OUTBOX_ENQUEUED',
  'AUTH_RESEND_NO_PENDING_CHALLENGE',
  'AUTH_RESEND_COOLDOWN_ACTIVE',
  'OUTBOX_WORKER_STARTED',
  'OUTBOX_WORKER_STOPPED',
  'OUTBOX_RECORD_CLAIMED',
  'OUTBOX_PROVIDER_ACCEPTED',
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
