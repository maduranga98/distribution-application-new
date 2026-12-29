import { HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { REP_CODE_PATTERN } from '../team/repCode';
import { isValidTimeZone } from '../platform/fields';
import { USERNAME_PATTERN } from './signInName';
import { COMPANY_MODES, CREATABLE_ROLES } from './roles';

const email = z.string().trim().toLowerCase().pipe(z.email());
/** An email a person owns; the .local domains are reserved for usernames and rep codes. */
const loginEmail = email.refine((value) => !value.endsWith('.local'), 'Invalid email');
const username = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.string().regex(USERNAME_PATTERN, '3 to 30 letters, numbers, dots or dashes'));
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
export type Plan = (typeof PLANS)[number];

/** How the new owner gets in: a temporary password shown once, or an emailed password-reset link. */
export const CREDENTIAL_MODES = ['password', 'invite'] as const;
export type CredentialMode = (typeof CREDENTIAL_MODES)[number];

/** Largest logo accepted in the createCompany payload, after base64 decoding. */
export const MAX_LOGO_BYTES = 1_000_000;
export const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value ?? '');

const optionalEmail = z
  .string()
  .trim()
  .toLowerCase()
  .max(120)
  .refine((value) => value === '' || z.email().safeParse(value).success, 'Invalid email')
  .nullish()
  .transform((value) => value ?? '');

const optionalPhone = z
  .string()
  .trim()
  .max(32)
  .regex(/^[+0-9()\s-]*$/, 'Invalid phone number')
  .nullish()
  .transform((value) => value ?? '');

const logoSchema = z.object({
  contentType: z.enum(LOGO_TYPES),
  /** The image, base64 encoded (no data: prefix). */
  data: z
    .string()
    .max(Math.ceil((MAX_LOGO_BYTES * 4) / 3) + 4)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, 'Invalid image data'),
});
export type LogoInput = z.infer<typeof logoSchema>;

export const createCompanySchema = z.object({
  // Step 1: company
  name: z.string().trim().min(2).max(120),
  legalName: optionalText(160),
  phone: optionalPhone,
  email: optionalEmail,
  address: optionalText(300),
  vatRegNo: optionalText(40),
  logo: logoSchema.nullish().transform((value) => value ?? null),
  // Step 2: setup
  mode: z.enum(COMPANY_MODES),
  invoicePrefix: z
    .string()
    .trim()
    .toUpperCase()
    .pipe(z.string().regex(/^[A-Z0-9]{1,6}$/)),
  plan: z.enum(PLANS).default('standard'),
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .refine(isValidTimeZone, 'Unknown time zone')
    .default('Asia/Colombo'),
  /** Whole percent, e.g. 18. */
  vatRate: z.number().int().min(0).max(100).default(18),
  defaultPaymentTermsDays: z.number().int().min(0).max(365).default(30),
  smsEnabled: z.boolean().default(false),
  /** Direct mode only: the name of the single (self) distributor. Defaults to the company name. */
  distributorName: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .nullish()
    .transform((value) => value ?? null),
  // Step 3: owner
  ownerEmail: email,
  ownerName: displayName,
  credentialMode: z.enum(CREDENTIAL_MODES).default('password'),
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
 * else with an email. A rep code left out is generated; only reps have one.
 */
export const createUserSchema = z
  .object({
    email: loginEmail.optional(),
    username: username.optional(),
    repCode: repCode.optional(),
    displayName,
    phone,
    role: z.enum(CREATABLE_ROLES),
    distributorId: optionalId,
    vehicleId: optionalId,
    dailyCashLimit: dailyCashLimit.default(0),
  })
  .superRefine((value, context) => {
    if (value.role === 'rep') return;
    if (Boolean(value.email) === Boolean(value.username)) {
      context.addIssue({
        code: 'custom',
        path: ['email'],
        message: 'Give a username or an email.',
      });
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

/** Only the fields present are changed. `distributorId` never changes here. */
export const updateUserSchema = z.object({
  uid: z.string().trim().min(1).max(128),
  displayName: displayName.optional(),
  phone: phone.optional(),
  role: z.enum(CREATABLE_ROLES).optional(),
  /** A new sign-in name, for anyone but a rep: one of the two. */
  email: loginEmail.optional(),
  username: username.optional(),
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
