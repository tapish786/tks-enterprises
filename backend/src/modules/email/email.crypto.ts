import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

function getEncryptionKey(): Buffer {
  const encoded = process.env.OUTBOX_ENCRYPTION_KEY;
  if (!encoded) throw new Error('OUTBOX_ENCRYPTION_KEY is not configured.');
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32) throw new Error('OUTBOX_ENCRYPTION_KEY must encode 32 bytes.');
  return key;
}

export function encryptOutboxMessage(value: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString('base64url')).join('.');
}

export function decryptOutboxMessage<T>(value: string): T {
  const [encodedIv, encodedTag, encodedData, ...extra] = value.split('.');
  if (!encodedIv || !encodedTag || !encodedData || extra.length > 0) throw new Error('Invalid outbox payload.');
  const decipher = createDecipheriv('aes-256-gcm', getEncryptionKey(), Buffer.from(encodedIv, 'base64url'));
  decipher.setAuthTag(Buffer.from(encodedTag, 'base64url'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encodedData, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
  return JSON.parse(decrypted) as T;
}
