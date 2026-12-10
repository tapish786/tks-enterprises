import { BrevoClient } from '@getbrevo/brevo';
import type { DiagnosticCategory } from '../../diagnostics.js';

export type BrevoFailureCategory = Extract<DiagnosticCategory,
  | 'BREVO_AUTH_FAILED'
  | 'BREVO_AUTHORIZATION_FAILED'
  | 'BREVO_CONFIGURATION_FAILED'
  | 'BREVO_CONNECTION_FAILED'
  | 'BREVO_RATE_LIMITED'
  | 'BREVO_PROVIDER_FAILED'
  | 'BREVO_PROVIDER_REJECTED'
  | 'BREVO_UNKNOWN_FAILED'>;

export class BrevoDeliveryError extends Error {
  constructor(readonly category: BrevoFailureCategory) {
    super('Brevo delivery failed');
    this.name = 'BrevoDeliveryError';
  }
}

function errorProperty(error: unknown, property: string): unknown {
  return typeof error === 'object' && error !== null && property in error
    ? (error as Record<string, unknown>)[property]
    : undefined;
}

function responseStatus(error: unknown): number | undefined {
  const statusCode = errorProperty(error, 'statusCode');
  if (typeof statusCode === 'number') return statusCode;
  const rawResponse = errorProperty(error, 'rawResponse');
  const status = errorProperty(rawResponse, 'status');
  return typeof status === 'number' ? status : undefined;
}

export function categorizeBrevoError(error: unknown): BrevoFailureCategory {
  if (error instanceof BrevoDeliveryError) return error.category;
  const status = responseStatus(error);
  if (status === 401) return 'BREVO_AUTH_FAILED';
  if (status === 403) return 'BREVO_AUTHORIZATION_FAILED';
  if (status === 429) return 'BREVO_RATE_LIMITED';
  // Brevo may report a rejected recipient with SMTP response 550 in its SDK error.
  if (status === 550) return 'BREVO_PROVIDER_REJECTED';
  if (status !== undefined && status >= 500) return 'BREVO_PROVIDER_FAILED';
  if (status !== undefined && status >= 400) return 'BREVO_PROVIDER_REJECTED';

  const code = errorProperty(error, 'code');
  const cause = errorProperty(error, 'cause');
  const causeCode = errorProperty(cause, 'code');
  const networkCode = (typeof code === 'string' ? code : typeof causeCode === 'string' ? causeCode : '').toUpperCase();
  if ([
    'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', 'ENOTFOUND', 'EAI_AGAIN',
    'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_SOCKET',
  ].includes(networkCode)) return 'BREVO_CONNECTION_FAILED';

  return 'BREVO_UNKNOWN_FAILED';
}

export interface OutboundEmail {
  to: string;
  subject: string;
  text: string;
  /** Stable outbox UUID used by Brevo's conservative 15-minute deduplication window. */
  idempotencyKey: string;
}

export const BREVO_IDEMPOTENCY_TTL_MS = 15 * 60_000;

interface BrevoConfiguration {
  apiKey: string;
  senderEmail: string;
  senderName: string;
}

interface BrevoEmailClient {
  transactionalEmails: {
    sendTransacEmail(
      email: {
        sender: { email: string; name: string };
        to: [{ email: string }];
        subject: string;
        textContent: string;
        headers: { idempotencyKey: string };
      },
      options: { maxRetries: 0 },
    ): Promise<unknown>;
  };
}

function readBrevoConfiguration(): BrevoConfiguration | null {
  const { BREVO_API_KEY, BREVO_SENDER_EMAIL, BREVO_SENDER_NAME } = process.env;
  if (!BREVO_API_KEY || !BREVO_SENDER_EMAIL || !BREVO_SENDER_NAME) return null;
  const apiKey = BREVO_API_KEY.trim();
  const senderEmail = BREVO_SENDER_EMAIL.trim();
  const senderName = BREVO_SENDER_NAME.trim();
  if (
    !apiKey
    || /\s/.test(apiKey)
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail)
    || !senderName
    || /[\r\n]/.test(senderName)
  ) return null;
  return { apiKey, senderEmail, senderName };
}

export function brevoIsConfigured(): boolean {
  return readBrevoConfiguration() !== null;
}

export class BrevoService {
  private client: BrevoEmailClient | null = null;
  private configuration: BrevoConfiguration | null = null;

  constructor(
    private readonly createClient: (apiKey: string) => BrevoEmailClient = (apiKey) =>
      new BrevoClient({ apiKey, maxRetries: 0 }) as unknown as BrevoEmailClient,
  ) {}

  async send(email: OutboundEmail): Promise<void> {
    try {
      const configuration = readBrevoConfiguration();
      if (!configuration) throw new BrevoDeliveryError('BREVO_CONFIGURATION_FAILED');
      if (!this.client || !this.matchesConfiguration(configuration)) {
        this.client = this.createClient(configuration.apiKey);
        this.configuration = configuration;
      }

      await this.client.transactionalEmails.sendTransacEmail({
        sender: { email: configuration.senderEmail, name: configuration.senderName },
        to: [{ email: email.to }],
        subject: email.subject,
        textContent: email.text,
        headers: { idempotencyKey: email.idempotencyKey },
      }, { maxRetries: 0 });
    } catch (error) {
      if (error instanceof BrevoDeliveryError) throw error;
      throw new BrevoDeliveryError(categorizeBrevoError(error));
    }
  }

  private matchesConfiguration(configuration: BrevoConfiguration): boolean {
    return this.configuration !== null
      && this.configuration.apiKey === configuration.apiKey
      && this.configuration.senderEmail === configuration.senderEmail
      && this.configuration.senderName === configuration.senderName;
  }
}
