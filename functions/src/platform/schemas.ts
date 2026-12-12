import { z } from 'zod';
import { PLANS } from '../auth/schemas';

const companyId = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[^/]+$/);

const uid = z.string().trim().min(1).max(128);

export const COMPANY_STATUSES = ['active', 'suspended'] as const;
export type CompanyStatus = (typeof COMPANY_STATUSES)[number];

/** Either field may be sent; each is checked only when present. */
export const availabilitySchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  ownerEmail: z.string().trim().toLowerCase().max(120).pipe(z.email()).optional(),
});

export const setCompanyStatusSchema = z.object({
  companyId,
  status: z.enum(COMPANY_STATUSES),
  reason: z
    .string()
    .trim()
    .max(300)
    .nullish()
    .transform((value) => value ?? ''),
});

export const setCompanyPlanSchema = z.object({ companyId, plan: z.enum(PLANS) });

export const companyIdSchema = z.object({ companyId });

export const SUPPORT_COLLECTIONS = [
  'users',
  'distributors',
  'stores',
  'products',
  'customers',
  'vehicles',
  'routes',
  'orders',
  'grns',
  'invoices',
  'payments',
  'auditLog',
] as const;
export type SupportCollection = (typeof SUPPORT_COLLECTIONS)[number];

export const MAX_SUPPORT_PAGE = 100;

/** Reads one company document (target 'company') or one page of a whitelisted collection. */
export const supportReadSchema = z.object({
  companyId,
  target: z.union([z.literal('company'), z.enum(SUPPORT_COLLECTIONS)]),
  /** The id of the last document of the previous page. */
  after: z.string().trim().min(1).max(256).nullish(),
  limit: z.number().int().min(1).max(MAX_SUPPORT_PAGE).default(50),
});

export const createPlatformUserSchema = z.object({
  email: z.string().trim().toLowerCase().max(120).pipe(z.email()),
  displayName: z.string().trim().min(2).max(120),
});

export const setPlatformUserActiveSchema = z.object({ uid, active: z.boolean() });
