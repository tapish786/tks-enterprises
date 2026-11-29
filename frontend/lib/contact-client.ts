export interface ContactEnquiryResult {
  enquiryId: string;
  submittedAt: string;
}

interface ContactSuccessResponse {
  success: true;
  data: Record<string, unknown>;
}

interface ContactFailureResponse {
  success: false;
  error: { message: string; details?: unknown };
}

type ContactResponse = ContactSuccessResponse | ContactFailureResponse;
const CONTACT_REQUEST_TIMEOUT_MS = 15_000;

const validationFieldLabels: Record<string, string> = {
  name: 'Full name',
  email: 'Email address',
  phone: 'Phone number',
  service: 'Service',
  message: 'Project details',
  website: 'Submission',
};

function validationMessage(details: unknown): string | null {
  if (!Array.isArray(details)) return null;
  const issues = details.flatMap((detail) => {
    if (!isRecord(detail) || typeof detail.path !== 'string' || typeof detail.message !== 'string') return [];
    const label = validationFieldLabels[detail.path];
    return label ? [`${label}: ${detail.message}`] : [];
  });
  return issues.length ? `Please check the following: ${issues.join('; ')}` : null;
}

function getContactApiUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL;
  if (configured) return `${configured.replace(/\/+$/, '')}/contact`;
  if (process.env.NODE_ENV === 'development') return 'http://localhost:5000/api/v1/contact';
  throw new Error('The contact API is not configured.');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readResponse(response: Response): Promise<ContactResponse> {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return { success: false, error: { message: 'The contact service returned an invalid response.' } };
  }
  if (!isRecord(payload) || typeof payload.success !== 'boolean') {
    return { success: false, error: { message: 'The contact service returned an invalid response.' } };
  }
  if (response.status === 429) {
    const retryAfterHeader = response.headers.get('Retry-After');
    const retryAfter = retryAfterHeader === null ? Number.NaN : Number(retryAfterHeader);
    if (Number.isFinite(retryAfter) && retryAfter >= 0) {
      const retryMessage = retryAfter < 60
        ? 'less than a minute'
        : `about ${Math.ceil(retryAfter / 60)} minutes`;
      return { success: false, error: { message: `You’ve sent several requests. Please wait ${retryMessage} before trying again.` } };
    }
    return { success: false, error: { message: 'You’ve sent several requests. Please wait a little before trying again.' } };
  }
  if (payload.success && isRecord(payload.data)) return { success: true, data: payload.data };
  if (!payload.success) {
    const error = isRecord(payload.error) ? payload.error : null;
    const validationDetails = error?.message === 'Request validation failed'
      ? validationMessage(error.details)
      : null;
    const message = validationDetails ?? (error && typeof error.message === 'string'
      ? error.message
      : 'The contact request could not be completed.');
    return { success: false, error: { message } };
  }
  return { success: false, error: { message: 'The contact service returned an invalid response.' } };
}

export async function submitContactEnquiry(
  input: { name: string; email: string; phone?: string; service: string; message: string; website?: string },
  idempotencyKey: string,
): Promise<ContactEnquiryResult> {
  let response: Response;
  try {
    response = await fetch(getContactApiUrl(), {
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      signal: AbortSignal.timeout(CONTACT_REQUEST_TIMEOUT_MS),
      body: JSON.stringify(input),
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new Error('The contact request timed out. Please try again; the same submission can be safely retried.');
    }
    throw new Error('Unable to reach the contact service. Check that the API is running and allows this site in its CORS settings.');
  }

  const result = await readResponse(response);
  if (!response.ok || !result.success) {
    throw new Error(result.success ? 'The contact request could not be completed.' : result.error.message);
  }
  const { enquiryId, submittedAt } = result.data;
  if (typeof enquiryId !== 'string' || typeof submittedAt !== 'string' || !Number.isFinite(Date.parse(submittedAt))) {
    throw new Error('The contact service returned an invalid response.');
  }
  return { enquiryId, submittedAt };
}
