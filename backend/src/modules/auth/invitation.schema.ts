import * as z from 'zod';

export const acceptInvitationSchema = z
  .object({
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    password: z.string().min(12).max(1024),
  })
  .strict();

export type AcceptInvitationRequest = z.infer<typeof acceptInvitationSchema>;
