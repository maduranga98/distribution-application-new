import { HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { COMPANY_MODES, CREATABLE_ROLES } from './roles';

const email = z.string().trim().toLowerCase().pipe(z.email());
const displayName = z.string().trim().min(2).max(120);
const optionalId = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[^/]+$/)
  .nullish()
  .transform((value) => value ?? null);

export const PLANS = ['starter', 'standard', 'pro'] as const;

export const createCompanySchema = z.object({
  name: z.string().trim().min(2).max(120),
  mode: z.enum(COMPANY_MODES),
  invoicePrefix: z
    .string()
    .trim()
    .toUpperCase()
    .pipe(z.string().regex(/^[A-Z0-9]{1,6}$/)),
  plan: z.enum(PLANS).default('standard'),
  ownerEmail: email,
  ownerName: displayName,
  smsTemplate: z.string().trim().min(1).max(320).optional(),
});
export type CreateCompanyInput = z.infer<typeof createCompanySchema>;

export const createUserSchema = z.object({
  email,
  displayName,
  phone: z
    .string()
    .trim()
    .max(32)
    .nullish()
    .transform((value) => value || null),
  role: z.enum(CREATABLE_ROLES),
  distributorId: optionalId,
  vehicleId: optionalId,
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const setUserActiveSchema = z.object({
  uid: z.string().trim().min(1).max(128),
  active: z.boolean(),
});
export type SetUserActiveInput = z.infer<typeof setUserActiveSchema>;

/** Parses callable data, turning validation failures into invalid-argument errors. */
export function parseInput<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    const path = issue?.path.join('.') ?? '';
    throw new HttpsError(
      'invalid-argument',
      path ? `Invalid ${path}: ${issue?.message ?? ''}` : (issue?.message ?? 'Invalid input.'),
    );
  }
  return result.data;
}
