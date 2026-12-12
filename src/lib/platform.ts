/**
 * The platform console: access, the create-company wizard (types, Zod schemas,
 * the payload sent to createCompany), reading the console's documents, filters
 * and the helpers behind the read-only support view.
 *
 * Error messages in the schemas are message keys, translated at display.
 * Money is never handled here. Percentages are whole numbers (VAT 18 = 18%).
 */

import { z } from 'zod';
import { COMPANY_MODES, type CompanyMode } from './access';
import { formatDateTime } from './dates';
import { isMessageKey, t, type MessageKey } from './i18n';
import { isRecord, readBool, readDate, readInt, readText } from './readers';

export const PLANS = ['starter', 'standard', 'pro'] as const;
export type Plan = (typeof PLANS)[number];

export const COMPANY_STATUSES = ['active', 'suspended'] as const;
export type CompanyStatus = (typeof COMPANY_STATUSES)[number];

export const CREDENTIAL_MODES = ['password', 'invite'] as const;
export type CredentialMode = (typeof CREDENTIAL_MODES)[number];

export const DEFAULT_TIMEZONE = 'Asia/Colombo';
export const DEFAULT_VAT_RATE = 18;
export const DEFAULT_PAYMENT_TERMS_DAYS = 30;

export function isPlan(value: unknown): value is Plan {
  return typeof value === 'string' && (PLANS as readonly string[]).includes(value);
}

export function isCompanyStatus(value: unknown): value is CompanyStatus {
  return typeof value === 'string' && (COMPANY_STATUSES as readonly string[]).includes(value);
}

// ------------------------------------------------------------------ access

/** Only a user with the platformAdmin claim may open /platform. A company role never can. */
export function canOpenPlatform(claims: { platformAdmin: boolean } | null): boolean {
  return claims?.platformAdmin === true;
}

// ------------------------------------------------------------- name checks

/**
 * The key two company names are compared by (letters and digits only, any
 * script, lower case, one hyphen between words). The same function runs in
 * Cloud Functions, which is what actually enforces uniqueness.
 */
export function companyNameKey(name: string): string {
  return name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Every IANA time zone the browser knows, the default first. */
export function timeZoneOptions(): string[] {
  let zones: string[];
  try {
    zones = Intl.supportedValuesOf('timeZone');
  } catch {
    zones = [];
  }
  return [DEFAULT_TIMEZONE, ...zones.filter((zone) => zone !== DEFAULT_TIMEZONE)];
}

// ------------------------------------------------------------------ wizard

export type WizardValues = {
  // Step 1: company
  name: string;
  legalName: string;
  phone: string;
  email: string;
  address: string;
  vatRegNo: string;
  // Step 2: setup
  mode: CompanyMode | '';
  invoicePrefix: string;
  plan: Plan;
  timezone: string;
  /** Whole percent, typed as text. */
  vatRate: string;
  /** Whole days, typed as text. */
  defaultPaymentTermsDays: string;
  smsEnabled: boolean;
  /** Direct mode only: the single distributor's name. */
  distributorName: string;
  // Step 3: owner
  ownerName: string;
  ownerEmail: string;
  credentialMode: CredentialMode;
};

export const WIZARD_STEPS = ['company', 'setup', 'owner', 'review'] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];

/** The fields each step asks for, so "Next" validates only its own. */
export const STEP_FIELDS: Record<Exclude<WizardStep, 'review'>, readonly (keyof WizardValues)[]> = {
  company: ['name', 'legalName', 'phone', 'email', 'address', 'vatRegNo'],
  setup: [
    'mode',
    'invoicePrefix',
    'plan',
    'timezone',
    'vatRate',
    'defaultPaymentTermsDays',
    'smsEnabled',
    'distributorName',
  ],
  owner: ['ownerName', 'ownerEmail', 'credentialMode'],
};

export function emptyWizardValues(): WizardValues {
  return {
    name: '',
    legalName: '',
    phone: '',
    email: '',
    address: '',
    vatRegNo: '',
    mode: '',
    invoicePrefix: '',
    plan: 'standard',
    timezone: DEFAULT_TIMEZONE,
    vatRate: String(DEFAULT_VAT_RATE),
    defaultPaymentTermsDays: String(DEFAULT_PAYMENT_TERMS_DAYS),
    smsEnabled: false,
    distributorName: '',
    ownerName: '',
    ownerEmail: '',
    credentialMode: 'password',
  };
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^[+0-9()\s-]*$/;

const required = 'platform.error.required' as const;
const tooLong = 'platform.error.tooLong' as const;

const requiredText = (min: number, max: number) =>
  z.string({ error: required }).trim().min(min, { error: required }).max(max, { error: tooLong });

const optionalText = (max: number) =>
  z.string({ error: required }).trim().max(max, { error: tooLong });

const emailField = z
  .string({ error: 'platform.error.email' })
  .trim()
  .max(120, { error: tooLong })
  .regex(EMAIL_PATTERN, { error: 'platform.error.email' });

const wholeNumber = (max: number) =>
  z
    .string({ error: 'platform.error.number' })
    .trim()
    .regex(/^\d{1,3}$/, { error: 'platform.error.number' })
    .refine((value) => Number(value) <= max, { error: 'platform.error.range' });

const wizardShape = {
  name: requiredText(2, 120).refine((value) => companyNameKey(value) !== '', {
    error: 'platform.error.nameChars',
  }),
  legalName: optionalText(160),
  phone: z
    .string({ error: required })
    .trim()
    .max(32, { error: tooLong })
    .regex(PHONE_PATTERN, { error: 'platform.error.phone' }),
  email: z
    .string({ error: 'platform.error.email' })
    .trim()
    .max(120, { error: tooLong })
    .refine((value) => value === '' || EMAIL_PATTERN.test(value), {
      error: 'platform.error.email',
    }),
  address: optionalText(300),
  vatRegNo: optionalText(40),
  mode: z.enum(COMPANY_MODES, { error: 'platform.error.mode' }),
  invoicePrefix: z
    .string({ error: 'platform.error.prefix' })
    .trim()
    .toUpperCase()
    .pipe(z.string().regex(/^[A-Z0-9]{1,6}$/, { error: 'platform.error.prefix' })),
  plan: z.enum(PLANS, { error: required }),
  timezone: z
    .string({ error: 'platform.error.timezone' })
    .trim()
    .refine(isValidTimeZone, { error: 'platform.error.timezone' }),
  vatRate: wholeNumber(100),
  defaultPaymentTermsDays: wholeNumber(365),
  smsEnabled: z.boolean({ error: required }),
  distributorName: optionalText(120),
  ownerName: requiredText(2, 120),
  ownerEmail: emailField,
  credentialMode: z.enum(CREDENTIAL_MODES, { error: required }),
};

/** The fields of the whole wizard. The direct-mode distributor name is checked in wizardErrors. */
export const wizardSchema = z.object(wizardShape);

export type WizardErrors = Partial<Record<keyof WizardValues, MessageKey>>;

/**
 * Every problem in the values, first message per field, as message keys. In
 * direct mode the single distributor needs a name; that rule is checked here,
 * not inside the schema, so it never depends on the other fields being valid.
 */
export function wizardErrors(values: WizardValues): WizardErrors {
  const errors: WizardErrors = {};
  const result = wizardSchema.safeParse(values);
  if (!result.success) {
    for (const issue of result.error.issues) {
      const field = String(issue.path[0] ?? '') as keyof WizardValues;
      if (field && !(field in errors) && isMessageKey(issue.message)) errors[field] = issue.message;
    }
  }
  if (
    values.mode === 'direct' &&
    values.distributorName.trim().length < 2 &&
    !errors.distributorName
  ) {
    errors.distributorName = 'platform.error.distributorName';
  }
  return errors;
}

/** The problems that belong to one step only. */
export function stepErrors(
  step: Exclude<WizardStep, 'review'>,
  values: WizardValues,
): WizardErrors {
  const all = wizardErrors(values);
  const own: WizardErrors = {};
  for (const field of STEP_FIELDS[step]) {
    const message = all[field];
    if (message) own[field] = message;
  }
  return own;
}

/** The logo, ready to send: base64 without a data: prefix. */
export type LogoPayload = { contentType: 'image/png' | 'image/jpeg' | 'image/webp'; data: string };

/** What createCompany receives. Field names match functions/src/auth/schemas.ts. */
export type CreateCompanyPayload = {
  name: string;
  legalName: string;
  phone: string;
  email: string;
  address: string;
  vatRegNo: string;
  logo: LogoPayload | null;
  mode: CompanyMode;
  invoicePrefix: string;
  plan: Plan;
  timezone: string;
  vatRate: number;
  defaultPaymentTermsDays: number;
  smsEnabled: boolean;
  distributorName: string | null;
  ownerName: string;
  ownerEmail: string;
  credentialMode: CredentialMode;
};

/** Validated form values to the callable payload. Throws if the values are not valid. */
export function toCreateCompanyPayload(
  values: WizardValues,
  logo: LogoPayload | null,
): CreateCompanyPayload {
  if (Object.keys(wizardErrors(values)).length > 0) {
    throw new Error('The company details are not valid.');
  }
  const parsed = wizardSchema.parse(values);
  return {
    name: parsed.name,
    legalName: parsed.legalName,
    phone: parsed.phone,
    email: parsed.email.toLowerCase(),
    address: parsed.address,
    vatRegNo: parsed.vatRegNo,
    logo,
    mode: parsed.mode,
    invoicePrefix: parsed.invoicePrefix,
    plan: parsed.plan,
    timezone: parsed.timezone,
    vatRate: Number(parsed.vatRate),
    defaultPaymentTermsDays: Number(parsed.defaultPaymentTermsDays),
    smsEnabled: parsed.smsEnabled,
    distributorName: parsed.mode === 'direct' ? parsed.distributorName.trim() : null,
    ownerName: parsed.ownerName,
    ownerEmail: parsed.ownerEmail.toLowerCase(),
    credentialMode: parsed.credentialMode,
  };
}

/** What createCompany returns (see functions/src/auth/createCompany.ts). */
export type CreatedCompany = {
  companyId: string;
  companyName: string;
  mode: CompanyMode;
  plan: Plan;
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  credentialMode: CredentialMode;
  temporaryPassword: string | null;
  inviteQueued: boolean;
  inviteLink: string | null;
  defaultStoreId: string;
  selfDistributorName: string | null;
  logoSaved: boolean | null;
};

/** The text behind "Copy login details": what to send the owner. */
export function loginDetailsText(result: CreatedCompany, signInUrl: string): string {
  const lines = [
    t('platform.login.company', { name: result.companyName }),
    t('platform.login.companyId', { id: result.companyId }),
    t('platform.login.url', { url: signInUrl }),
    t('platform.login.email', { email: result.ownerEmail }),
  ];
  if (result.temporaryPassword) {
    lines.push(t('platform.login.password', { password: result.temporaryPassword }));
    lines.push(t('platform.login.change'));
  } else if (result.inviteLink) {
    lines.push(t('platform.login.inviteLink', { link: result.inviteLink }));
  }
  return lines.join('\n');
}

/** A plain-language sentence for what a mode means, used in the wizard and the review. */
export function modeSummaryKey(mode: CompanyMode): MessageKey {
  return mode === 'direct' ? 'platform.mode.direct.summary' : 'platform.mode.principal.summary';
}

// ------------------------------------------------------- console documents

export type PlatformCompany = {
  id: string;
  name: string;
  legalName: string;
  mode: CompanyMode;
  plan: Plan;
  status: CompanyStatus;
  statusReason: string;
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  invoicePrefix: string;
  timezone: string;
  createdAt: Date | null;
  /** From companyStats; null until the first count has been written. */
  distributors: number | null;
  reps: number | null;
  invoices: number | null;
};

export type CompanyCounts = { distributors: number; reps: number; invoices: number };

/** Reads a platformCompanies document, filling anything missing with safe defaults. */
export function parsePlatformCompany(id: string, raw: unknown): PlatformCompany {
  const data = isRecord(raw) ? raw : {};
  const mode = data.mode;
  const plan = data.plan;
  const status = data.status;
  return {
    id,
    name: readText(data, 'name'),
    legalName: readText(data, 'legalName'),
    mode: mode === 'direct' ? 'direct' : 'principal',
    plan: isPlan(plan) ? plan : 'standard',
    status: isCompanyStatus(status) ? status : 'active',
    statusReason: readText(data, 'statusReason'),
    ownerUid: readText(data, 'ownerUid'),
    ownerEmail: readText(data, 'ownerEmail'),
    ownerName: readText(data, 'ownerName'),
    invoicePrefix: readText(data, 'invoicePrefix'),
    timezone: readText(data, 'timezone') || DEFAULT_TIMEZONE,
    createdAt: readDate(data, 'createdAt'),
    distributors: null,
    reps: null,
    invoices: null,
  };
}

/** Reads a companyStats document; null when it is missing or has no counts. */
export function parseCompanyCounts(raw: unknown): CompanyCounts | null {
  if (!isRecord(raw)) return null;
  return {
    distributors: Math.max(0, readInt(raw, 'distributors')),
    reps: Math.max(0, readInt(raw, 'reps')),
    invoices: Math.max(0, readInt(raw, 'invoices')),
  };
}

/** Puts the counts on the company rows they belong to. */
export function withCounts(
  companies: readonly PlatformCompany[],
  counts: ReadonlyMap<string, CompanyCounts>,
): PlatformCompany[] {
  return companies.map((company) => {
    const own = counts.get(company.id);
    return own ? { ...company, ...own } : company;
  });
}

export type CompanyFilters = {
  mode: CompanyMode | '';
  plan: Plan | '';
  status: CompanyStatus | '';
};

export const NO_FILTERS: CompanyFilters = { mode: '', plan: '', status: '' };

export function filterCompanies(
  companies: readonly PlatformCompany[],
  filters: CompanyFilters,
): PlatformCompany[] {
  return companies.filter(
    (company) =>
      (filters.mode === '' || company.mode === filters.mode) &&
      (filters.plan === '' || company.plan === filters.plan) &&
      (filters.status === '' || company.status === filters.status),
  );
}

export type AuditDetail = Record<string, string | number | boolean | null>;

export type PlatformAuditEntry = {
  id: string;
  at: Date | null;
  what: string;
  companyId: string | null;
  actorUid: string;
  actorEmail: string;
  detail: AuditDetail;
};

export function parseAuditEntry(id: string, raw: unknown): PlatformAuditEntry {
  const data = isRecord(raw) ? raw : {};
  const detail: AuditDetail = {};
  if (isRecord(data.detail)) {
    for (const [key, value] of Object.entries(data.detail)) {
      if (
        value === null ||
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean'
      ) {
        detail[key] = value;
      }
    }
  }
  const companyId = data.companyId;
  return {
    id,
    at: readDate(data, 'at'),
    what: readText(data, 'what'),
    companyId: typeof companyId === 'string' && companyId !== '' ? companyId : null,
    actorUid: readText(data, 'actorUid'),
    actorEmail: readText(data, 'actorEmail'),
    detail,
  };
}

/** The label for an audit entry; unknown events show their raw name. */
export function auditLabel(what: string): string {
  const key = `platform.audit.${what}`;
  return isMessageKey(key) ? t(key) : what;
}

/** Detail pairs as "key: value" text, for the audit table. */
export function auditDetailText(detail: AuditDetail): string {
  return Object.entries(detail)
    .filter(([, value]) => value !== '' && value !== null)
    .map(([key, value]) => `${key}: ${String(value)}`)
    .join(' · ');
}

export type PlatformUser = {
  uid: string;
  email: string;
  displayName: string;
  active: boolean;
  createdAt: Date | null;
};

export function parsePlatformUser(uid: string, raw: unknown): PlatformUser {
  const data = isRecord(raw) ? raw : {};
  return {
    uid,
    email: readText(data, 'email'),
    displayName: readText(data, 'displayName'),
    active: readBool(data, 'active', true),
    createdAt: readDate(data, 'createdAt'),
  };
}

/** The platform-user form: a name and an email. */
export const platformUserSchema = z.object({
  displayName: requiredText(2, 120),
  email: emailField,
});
export type PlatformUserValues = z.infer<typeof platformUserSchema>;

/** The plan form. */
export const planSchema = z.object({ plan: z.enum(PLANS, { error: required }) });
export type PlanValues = z.infer<typeof planSchema>;

/** The "Switch to company" form: any registered company. */
export const switchCompanySchema = z.object({
  companyId: z.string({ error: required }).trim().min(1, { error: required }),
});
export type SwitchCompanyValues = z.infer<typeof switchCompanySchema>;

/** The reason typed when suspending a company (optional). */
export const suspendSchema = z.object({
  reason: z.string({ error: required }).trim().max(300, { error: tooLong }),
});
export type SuspendValues = z.infer<typeof suspendSchema>;

// ----------------------------------------------------------------- support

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

export function isSupportCollection(value: string | undefined): value is SupportCollection {
  return value !== undefined && (SUPPORT_COLLECTIONS as readonly string[]).includes(value);
}

export type SupportDoc = { id: string; data: Record<string, unknown> };

/** Fields shown first, in this order, when a document has them. */
const PREFERRED_COLUMNS = [
  'name',
  'displayName',
  'code',
  'sku',
  'orderNo',
  'billNo',
  'grnNo',
  'number',
  'email',
  'role',
  'status',
  'type',
  'distributorId',
  'total',
  'balance',
  'active',
  'createdAt',
  'what',
];

const MAX_COLUMNS = 7;

function isScalar(value: unknown): value is string | number | boolean | null {
  return value === null || ['string', 'number', 'boolean'].includes(typeof value);
}

/**
 * The columns for a support table: the preferred fields the documents have,
 * then the most common other plain fields, up to a limit. Nested values are
 * left to the document viewer.
 */
export function supportColumns(docs: readonly SupportDoc[]): string[] {
  const seen = new Map<string, number>();
  for (const doc of docs) {
    for (const [key, value] of Object.entries(doc.data)) {
      if (isScalar(value)) seen.set(key, (seen.get(key) ?? 0) + 1);
    }
  }
  const preferred = PREFERRED_COLUMNS.filter((key) => seen.has(key));
  const others = [...seen.entries()]
    .filter(([key]) => !PREFERRED_COLUMNS.includes(key))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([key]) => key);
  return [...preferred, ...others].slice(0, MAX_COLUMNS);
}

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** A value as table text: instants as Colombo dates, nested values summarised. */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') {
    return ISO_INSTANT.test(value) && !Number.isNaN(Date.parse(value))
      ? formatDateTime(value)
      : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return `[${value.length}]`;
  return '{…}';
}

/** Parses the support callable's document list defensively. */
export function parseSupportDocs(raw: unknown): SupportDoc[] {
  if (!Array.isArray(raw)) return [];
  const docs: SupportDoc[] = [];
  for (const item of raw) {
    if (isRecord(item) && typeof item.id === 'string') {
      docs.push({ id: item.id, data: isRecord(item.data) ? item.data : {} });
    }
  }
  return docs;
}
