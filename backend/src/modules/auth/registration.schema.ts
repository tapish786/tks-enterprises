import * as z from 'zod';

export const registerSchema = z.object({
  displayName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(320).transform((email) => email.toLowerCase()),
  password: z.string().min(12).max(1024),
}).strict();

export const verifyEmailSchema = z.object({
  email: z.string().trim().email().max(320).transform((email) => email.toLowerCase()),
  code: z.string().regex(/^\d{6}$/),
}).strict();

export const resendVerificationSchema = z.object({
  email: z.string().trim().email().max(320).transform((email) => email.toLowerCase()),
}).strict();
