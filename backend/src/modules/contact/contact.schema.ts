import * as z from 'zod';

export const contactServices = [
  'Web Development',
  'SEO',
  'UI/UX Design',
  'Graphic Design',
  'WordPress Development',
  'Website Maintenance',
  'Other',
] as const;

export const contactSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    email: z.string().trim().email().max(320).transform((email) => email.toLowerCase()),
    phone: z.string().trim().min(7).max(40).optional(),
    service: z.enum(contactServices),
    message: z.string().trim().min(10).max(2000),
    website: z.string().max(200).optional(),
  })
  .strict();

export type ContactRequest = z.infer<typeof contactSchema>;
