import { HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { REP_CODE_PATTERN } from '../team/repCode';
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

/** Highest daily cash limit accepted: Rs. 100,000,000.00 in integer cents. */
export const MAX_DAILY_CASH_LIMIT_CENTS = 10_000_000_000;

const repCode = z
  .string()
  .trim()
  .toUpperCase()
  .pipe(z.string().regex(REP_CODE_PATTERN, '3 to 4 uppercase letters or digits'));

const dailyCashLimit = z.number().int().min(0).max(MAX_DAILY_CASH_LIMIT_CENTS);

const phone = z
  .string()
  .trim()
  .max(32)
  .nullish()
  .transform((value) => value || null);

/** An id that may be set, cleared (null) or left alone (undefined). */
const changeableId = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[^/]+$/)
  .nullable()
  .optional();

/**
 * Reps sign in with a rep code (their login email is made from it), everyone
 * else with an email. Exactly one of the two is required, by role.
 */
export const createUserSchema = z
  .object({
    email: email.optional(),
    repCode: repCode.optional(),
    displayName,
    phone,
    role: z.enum(CREATABLE_ROLES),
    distributorId: optionalId,
    vehicleId: optionalId,
    dailyCashLimit: dailyCashLimit.default(0),
  })
  .superRefine((value, context) => {
    if (value.role === 'rep') {
      if (!value.repCode) {
        context.addIssue({ code: 'custom', path: ['repCode'], message: 'A rep code is required.' });
      }
      return;
    }
    if (!value.email) {
      context.addIssue({ code: 'custom', path: ['email'], message: 'An email is required.' });
    }
    if (value.repCode) {
      context.addIssue({
        code: 'custom',
        path: ['repCode'],
        message: 'Only reps have a rep code.',
      });
    }
  });
export type CreateUserInput = z.infer<typeof createUserSchema>;

/** Only the fields present are changed. `distributorId` and the login email never change here. */
export const updateUserSchema = z.object({
  uid: z.string().trim().min(1).max(128),
  displayName: displayName.optional(),
  phone: phone.optional(),
  role: z.enum(CREATABLE_ROLES).optional(),
  repCode: repCode.optional(),
  vehicleId: changeableId,
  dailyCashLimit: dailyCashLimit.optional(),
});
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const resetUserPasswordSchema = z.object({
  uid: z.string().trim().min(1).max(128),
});
export type ResetUserPasswordInput = z.infer<typeof resetUserPasswordSchema>;

export const assignVehicleSchema = z.object({
  vehicleId: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .regex(/^[^/]+$/),
  repId: changeableId.transform((value) => value ?? null),
});
export type AssignVehicleInput = z.infer<typeof assignVehicleSchema>;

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
