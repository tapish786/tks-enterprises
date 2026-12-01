import nodemailer, { type Transporter } from 'nodemailer';
import type { DiagnosticCategory } from '../../diagnostics.js';

export type SmtpFailureCategory = Extract<DiagnosticCategory,
  'SMTP_AUTH_FAILED' | 'SMTP_CONNECTION_FAILED' | 'SMTP_TLS_FAILED' | 'SMTP_PROVIDER_REJECTED' | 'SMTP_UNKNOWN_FAILED'>;

export class SmtpDeliveryError extends Error {
  constructor(readonly category: SmtpFailureCategory) {
    super('SMTP delivery failed');
    this.name = 'SmtpDeliveryError';
  }
}

function errorProperty(error: unknown, property: string): unknown {
  return typeof error === 'object' && error !== null && property in error
    ? (error as Record<string, unknown>)[property]
    : undefined;
}

export function categorizeSmtpError(error: unknown): SmtpFailureCategory {
  const code = typeof errorProperty(error, 'code') === 'string'
    ? (errorProperty(error, 'code') as string).toUpperCase()
    : '';
  const command = typeof errorProperty(error, 'command') === 'string'
    ? (errorProperty(error, 'command') as string).toUpperCase()
    : '';
  const responseCode = errorProperty(error, 'responseCode');

  if (code === 'EAUTH' || command === 'AUTH' || responseCode === 534 || responseCode === 535) {
    return 'SMTP_AUTH_FAILED';
  }

  if (
    command === 'STARTTLS'
    || code === 'ETLS'
    || code === 'CERT_HAS_EXPIRED'
    || code === 'DEPTH_ZERO_SELF_SIGNED_CERT'
    || code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE'
    || code.startsWith('ERR_TLS_')
    || code.startsWith('ERR_SSL_')
  ) {
    return 'SMTP_TLS_FAILED';
  }

  if ([
    'ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ECONNREFUSED', 'ECONNRESET',
    'EHOSTUNREACH', 'ENETUNREACH', 'ENOTFOUND', 'EAI_AGAIN',
  ].includes(code)) {
    return 'SMTP_CONNECTION_FAILED';
  }

  if (typeof responseCode === 'number' && responseCode >= 400 && responseCode <= 599) {
    return 'SMTP_PROVIDER_REJECTED';
  }

  return 'SMTP_UNKNOWN_FAILED';
}

export interface OutboundEmail {
  to: string;
  subject: string;
  text: string;
  messageId?: string;
}

interface SmtpConfiguration {
  host: string;
  port: number;
  user: string;
  password: string;
  from: string;
}

function readSmtpConfiguration(): SmtpConfiguration | null {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM } = process.env;
  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASSWORD || !SMTP_FROM) return null;
  const port = Number(SMTP_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('SMTP_PORT must be a valid TCP port.');
  }
  return { host: SMTP_HOST, port, user: SMTP_USER, password: SMTP_PASSWORD, from: SMTP_FROM };
}

export function smtpIsConfigured(): boolean {
  return readSmtpConfiguration() !== null;
}

export class SmtpService {
  private transporter: Transporter | null = null;
  private configuration: SmtpConfiguration | null = null;

  constructor(private readonly createTransport: typeof nodemailer.createTransport = nodemailer.createTransport) {}

  async send(email: OutboundEmail): Promise<void> {
    try {
      const configuration = readSmtpConfiguration();
      if (!configuration) throw new Error('SMTP is not configured.');
      if (!this.transporter || !this.matchesConfiguration(configuration)) {
        this.transporter = this.createTransport({
          host: configuration.host,
          port: configuration.port,
          secure: configuration.port === 465,
          requireTLS: configuration.port !== 465,
          auth: { user: configuration.user, pass: configuration.password },
          tls: { rejectUnauthorized: true },
          connectionTimeout: 120_000,
          greetingTimeout: 30_000,
          socketTimeout: 240_000,
        });
        this.configuration = configuration;
      }
      await this.transporter.sendMail({ from: configuration.from, ...email });
    } catch (error) {
      throw new SmtpDeliveryError(categorizeSmtpError(error));
    }
  }

  private matchesConfiguration(configuration: SmtpConfiguration): boolean {
    return this.configuration !== null
      && this.configuration.host === configuration.host
      && this.configuration.port === configuration.port
      && this.configuration.user === configuration.user
      && this.configuration.password === configuration.password
      && this.configuration.from === configuration.from;
  }
}
