/**
 * Company settings: types, defaults, per-tab Zod schemas, reading a company
 * document tolerantly, and building validated updates and audit diffs.
 *
 * Settings live in companies/{companyId}.settings. The company display name
 * stays at companies/{companyId}.name, and the invoice prefix (set by the
 * platform) at companies/{companyId}.invoicePrefix; both are outside `settings`. Error messages in the schemas are message keys, translated at display.
 */

import { z } from 'zod';
import { isCompanyMode, type CompanyMode } from './access';
import { findUnknownCreditPlaceholders } from './creditReminder';
import { findUnknownPlaceholders } from './sms';

export const SETTINGS_SECTIONS = ['company', 'numbering', 'stock', 'sales', 'messaging'] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export const CREDIT_LIMIT_MODES = ['warn', 'block'] as const;
export type CreditLimitMode = (typeof CREDIT_LIMIT_MODES)[number];

/** The credit.reminder template: what a shop is texted about its balance. */
export const DEFAULT_CREDIT_REMINDER_TEMPLATE =
  'Dear {customerName}, your balance with {distributorName} is {amount}. Please arrange payment. Thank you.';

export const DEFAULT_SMS_TEMPLATE =
  'Hi {distributorName}, order {orderNo} (bill {billNo}, {amount}) leaves on {dispatchDate} in vehicle {vehicleNo}.';

export type CompanySettings = {
  mode: CompanyMode;
  // Company
  legalName: string;
  address: string;
  phone: string;
  email: string;
  vatRegNo: string;
  logoUrl: string;
  /** Storage path of the current logo, so it can be replaced or removed. */
  logoPath: string;
  receiptFooter: string;
  invoiceFooter: string;
  /** Where distributors pay; printed on bills. */
  bankName: string;
  bankBranch: string;
  bankAccountName: string;
  bankAccountNo: string;
  // Numbering
  orderPrefix: string;
  billPrefix: string;
  grnPrefix: string;
  // Stock
  allowNegativeStock: boolean;
  lowStockThreshold: number;
  /**
   * LKR cents. A distributor's stock adjustment (or stocktake) worth more than
   * this at cost waits for an owner or manager. 0 means always allowed.
   */
  stockAdjustApprovalValue: number;
  // Sales rules (percentages are whole numbers)
  vatRate: number;
  defaultPaymentTermsDays: number;
  maxRepDiscountPercent: number;
  creditLimitMode: CreditLimitMode;
  /** Whole days an invoice may run past its credit days before the daily check flags the shop. */
  creditGraceDays: number;
  allowFreeReturns: boolean;
  attendanceRequired: boolean;
  /** Whether the company may see each distributor's shops (read-only) on its page. */
  companySeesShopData: boolean;
  // Messaging
  smsEnabled: boolean;
  smsTemplate: string;
  /** The credit.reminder template, sent to shops from the Balances page. */
  smsCreditReminderTemplate: string;
  /** Text the distributor when a GRN is sent ("GRN GRN-000012 sent, 3 items"). Needs smsEnabled. */
  smsGrnSent: boolean;
  /** Email the company owners when a distributor places an order (Trigger Email extension). */
  orderEmailEnabled: boolean;
  /** Email the company owners yesterday's totals every morning (Trigger Email extension). */
  dailySummaryEmail: boolean;
  /** LKR cents per SMS part (58 means LKR 0.58). */
  smsCostPerPart: number;
  /** Set by support only; never written from the dashboard. */
  smsSenderId: string;
};

export const SETTINGS_DEFAULTS: CompanySettings = {
  mode: 'principal',
  legalName: '',
  address: '',
  phone: '',
  email: '',
  vatRegNo: '',
  logoUrl: '',
  logoPath: '',
  receiptFooter: '',
  invoiceFooter: '',
  bankName: '',
  bankBranch: '',
  bankAccountName: '',
  bankAccountNo: '',
  orderPrefix: 'ORD',
  billPrefix: 'DB',
  grnPrefix: 'GRN',
  allowNegativeStock: false,
  lowStockThreshold: 10,
  stockAdjustApprovalValue: 0,
  vatRate: 18,
  defaultPaymentTermsDays: 30,
  maxRepDiscountPercent: 0,
  creditLimitMode: 'warn',
  creditGraceDays: 0,
  allowFreeReturns: false,
  attendanceRequired: false,
  companySeesShopData: true,
  smsEnabled: false,
  smsTemplate: DEFAULT_SMS_TEMPLATE,
  smsCreditReminderTemplate: DEFAULT_CREDIT_REMINDER_TEMPLATE,
  smsGrnSent: false,
  orderEmailEnabled: false,
  dailySummaryEmail: false,
  smsCostPerPart: 58,
  smsSenderId: '',
};

// ---------------------------------------------------------------- schemas

const PHONE_PATTERN = /^\+?[0-9 ()-]{7,20}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PREFIX_PATTERN = /^[A-Z][A-Z0-9]{0,4}$/;
const URL_PATTERN = /^https?:\/\//;

const requiredText = (max: number) =>
  z
    .string({ error: 'settings.error.required' })
    .trim()
    .min(1, { error: 'settings.error.required' })
    .max(max, { error: 'settings.error.tooLong' });

const optionalText = (max: number) =>
  z
    .string({ error: 'settings.error.required' })
    .trim()
    .max(max, { error: 'settings.error.tooLong' });

const wholeNumber = (min: number, max: number, rangeError: string) =>
  z
    .number({ error: 'settings.error.number' })
    .int({ error: 'settings.error.integer' })
    .min(min, { error: rangeError })
    .max(max, { error: rangeError });

const prefix = z
  .string({ error: 'settings.error.required' })
  .trim()
  .toUpperCase()
  .regex(PREFIX_PATTERN, { error: 'settings.error.prefix' });

export const companySchema = z.object({
  name: requiredText(120),
  legalName: optionalText(160),
  address: optionalText(300),
  phone: optionalText(20).refine((value) => value === '' || PHONE_PATTERN.test(value), {
    error: 'settings.error.phone',
  }),
  email: optionalText(120).refine((value) => value === '' || EMAIL_PATTERN.test(value), {
    error: 'settings.error.email',
  }),
  vatRegNo: optionalText(40),
  logoUrl: optionalText(2048).refine((value) => value === '' || URL_PATTERN.test(value), {
    error: 'settings.error.url',
  }),
  logoPath: optionalText(300),
  receiptFooter: optionalText(300),
  invoiceFooter: optionalText(300),
  bankName: optionalText(100),
  bankBranch: optionalText(100),
  bankAccountName: optionalText(100),
  bankAccountNo: optionalText(40),
});

/**
 * Prefixes that are fixed for every company and shown read-only in Settings >
 * Numbering. Each has its own counter (companies/{id}/counters/{counter});
 * functions/src/auth/counter.ts holds the same table.
 */
export const FIXED_NUMBERING = [
  { counter: 'loading', prefix: 'LD', labelKey: 'settings.numbering.loading' },
  { counter: 'claim', prefix: 'CL', labelKey: 'settings.numbering.claim' },
  { counter: 'creditNote', prefix: 'CN', labelKey: 'settings.numbering.creditNote' },
  { counter: 'shopCreditNote', prefix: 'CCN', labelKey: 'settings.numbering.shopCreditNote' },
  { counter: 'deposit', prefix: 'DEP', labelKey: 'settings.numbering.deposit' },
  { counter: 'expense', prefix: 'EXP', labelKey: 'settings.numbering.expense' },
] as const;

const FIXED_PREFIXES: readonly string[] = FIXED_NUMBERING.map((entry) => entry.prefix);

export const numberingSchema = z
  .object({
    orderPrefix: prefix,
    billPrefix: prefix,
    grnPrefix: prefix,
  })
  .superRefine((value, context) => {
    const fields = ['orderPrefix', 'billPrefix', 'grnPrefix'] as const;
    for (const field of fields) {
      const duplicate =
        FIXED_PREFIXES.includes(value[field]) ||
        fields.some((other) => other !== field && value[other] === value[field]);
      if (duplicate) {
        context.addIssue({
          code: 'custom',
          path: [field],
          message: 'settings.error.prefixDuplicate',
        });
      }
    }
  });

export const stockSchema = z.object({
  allowNegativeStock: z.boolean(),
  lowStockThreshold: wholeNumber(0, 1_000_000, 'settings.error.count'),
  stockAdjustApprovalValue: wholeNumber(0, 100_000_000_000, 'settings.error.count'),
});

export const salesSchema = z.object({
  vatRate: wholeNumber(0, 100, 'settings.error.percent'),
  defaultPaymentTermsDays: wholeNumber(0, 365, 'settings.error.days'),
  maxRepDiscountPercent: wholeNumber(0, 100, 'settings.error.percent'),
  creditLimitMode: z.enum(CREDIT_LIMIT_MODES, { error: 'settings.error.required' }),
  creditGraceDays: wholeNumber(0, 365, 'settings.error.days'),
  allowFreeReturns: z.boolean(),
  attendanceRequired: z.boolean(),
  companySeesShopData: z.boolean(),
});

export const SMS_TEMPLATE_MAX = 480;

export const messagingSchema = z
  .object({
    smsEnabled: z.boolean(),
    smsGrnSent: z.boolean(),
    orderEmailEnabled: z.boolean(),
    dailySummaryEmail: z.boolean(),
    smsCostPerPart: wholeNumber(0, 100_000, 'settings.error.count'),
    smsTemplate: z
      .string({ error: 'settings.error.required' })
      .trim()
      .max(SMS_TEMPLATE_MAX, { error: 'settings.error.tooLong' }),
    smsCreditReminderTemplate: z
      .string({ error: 'settings.error.required' })
      .trim()
      .max(SMS_TEMPLATE_MAX, { error: 'settings.error.tooLong' }),
  })
  .superRefine((value, context) => {
    if (findUnknownCreditPlaceholders(value.smsCreditReminderTemplate).length > 0) {
      context.addIssue({
        code: 'custom',
        path: ['smsCreditReminderTemplate'],
        message: 'settings.error.placeholder',
      });
    }
    if (value.smsEnabled && value.smsTemplate === '') {
      context.addIssue({
        code: 'custom',
        path: ['smsTemplate'],
        message: 'settings.error.required',
      });
    }
    if (findUnknownPlaceholders(value.smsTemplate).length > 0) {
      context.addIssue({
        code: 'custom',
        path: ['smsTemplate'],
        message: 'settings.error.placeholder',
      });
    }
  });

export type SectionValues = {
  company: z.infer<typeof companySchema>;
  numbering: z.infer<typeof numberingSchema>;
  stock: z.infer<typeof stockSchema>;
  sales: z.infer<typeof salesSchema>;
  messaging: z.infer<typeof messagingSchema>;
};

export const SECTION_SCHEMAS: { [S in SettingsSection]: z.ZodType<SectionValues[S]> } = {
  company: companySchema,
  numbering: numberingSchema,
  stock: stockSchema,
  sales: salesSchema,
  messaging: messagingSchema,
};

// ------------------------------------------------------------ reading data

export type CompanyDoc = {
  name: string;
  /** Set by the platform at company creation (top level); owners cannot change it. */
  invoicePrefix: string;
  settings: CompanySettings;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pickString(source: Record<string, unknown>, key: keyof CompanySettings): string {
  const value = source[key];
  const fallback = SETTINGS_DEFAULTS[key];
  return typeof value === 'string' ? value : typeof fallback === 'string' ? fallback : '';
}

function pickBoolean(source: Record<string, unknown>, key: keyof CompanySettings): boolean {
  const value = source[key];
  const fallback = SETTINGS_DEFAULTS[key];
  return typeof value === 'boolean' ? value : fallback === true;
}

function pickInteger(source: Record<string, unknown>, key: keyof CompanySettings): number {
  const value = source[key];
  const fallback = SETTINGS_DEFAULTS[key];
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  return typeof fallback === 'number' ? fallback : 0;
}

/** Reads a company document, filling anything missing or malformed with defaults. */
export function parseCompanyDoc(raw: unknown): CompanyDoc {
  const data = isRecord(raw) ? raw : {};
  const source = isRecord(data.settings) ? data.settings : {};
  const mode = source.mode;
  const creditMode = source.creditLimitMode;
  return {
    name: typeof data.name === 'string' ? data.name : '',
    invoicePrefix:
      typeof data.invoicePrefix === 'string' && data.invoicePrefix ? data.invoicePrefix : 'INV',
    settings: {
      mode: isCompanyMode(mode) ? mode : SETTINGS_DEFAULTS.mode,
      legalName: pickString(source, 'legalName'),
      address: pickString(source, 'address'),
      phone: pickString(source, 'phone'),
      email: pickString(source, 'email'),
      vatRegNo: pickString(source, 'vatRegNo'),
      logoUrl: pickString(source, 'logoUrl'),
      logoPath: pickString(source, 'logoPath'),
      receiptFooter: pickString(source, 'receiptFooter'),
      invoiceFooter: pickString(source, 'invoiceFooter'),
      bankName: pickString(source, 'bankName'),
      bankBranch: pickString(source, 'bankBranch'),
      bankAccountName: pickString(source, 'bankAccountName'),
      bankAccountNo: pickString(source, 'bankAccountNo'),
      orderPrefix: pickString(source, 'orderPrefix') || SETTINGS_DEFAULTS.orderPrefix,
      billPrefix: pickString(source, 'billPrefix') || SETTINGS_DEFAULTS.billPrefix,
      grnPrefix: pickString(source, 'grnPrefix') || SETTINGS_DEFAULTS.grnPrefix,
      allowNegativeStock: pickBoolean(source, 'allowNegativeStock'),
      lowStockThreshold: pickInteger(source, 'lowStockThreshold'),
      stockAdjustApprovalValue: pickInteger(source, 'stockAdjustApprovalValue'),
      vatRate: pickInteger(source, 'vatRate'),
      defaultPaymentTermsDays: pickInteger(source, 'defaultPaymentTermsDays'),
      maxRepDiscountPercent: pickInteger(source, 'maxRepDiscountPercent'),
      creditLimitMode: creditMode === 'block' || creditMode === 'warn' ? creditMode : 'warn',
      creditGraceDays: pickInteger(source, 'creditGraceDays'),
      allowFreeReturns: pickBoolean(source, 'allowFreeReturns'),
      attendanceRequired: pickBoolean(source, 'attendanceRequired'),
      companySeesShopData: pickBoolean(source, 'companySeesShopData'),
      smsEnabled: pickBoolean(source, 'smsEnabled'),
      smsTemplate: pickString(source, 'smsTemplate'),
      smsCreditReminderTemplate: pickString(source, 'smsCreditReminderTemplate'),
      smsGrnSent: pickBoolean(source, 'smsGrnSent'),
      orderEmailEnabled: pickBoolean(source, 'orderEmailEnabled'),
      dailySummaryEmail: pickBoolean(source, 'dailySummaryEmail'),
      smsCostPerPart: pickInteger(source, 'smsCostPerPart'),
      smsSenderId: pickString(source, 'smsSenderId'),
    },
  };
}

/** The editable values of one tab, as currently stored. */
export function sectionValues<S extends SettingsSection>(
  section: S,
  doc: CompanyDoc,
): SectionValues[S] {
  const s = doc.settings;
  const all: SectionValues = {
    company: {
      name: doc.name,
      legalName: s.legalName,
      address: s.address,
      phone: s.phone,
      email: s.email,
      vatRegNo: s.vatRegNo,
      logoUrl: s.logoUrl,
      logoPath: s.logoPath,
      receiptFooter: s.receiptFooter,
      invoiceFooter: s.invoiceFooter,
      bankName: s.bankName,
      bankBranch: s.bankBranch,
      bankAccountName: s.bankAccountName,
      bankAccountNo: s.bankAccountNo,
    },
    numbering: {
      orderPrefix: s.orderPrefix,
      billPrefix: s.billPrefix,
      grnPrefix: s.grnPrefix,
    },
    stock: {
      allowNegativeStock: s.allowNegativeStock,
      lowStockThreshold: s.lowStockThreshold,
      stockAdjustApprovalValue: s.stockAdjustApprovalValue,
    },
    sales: {
      vatRate: s.vatRate,
      defaultPaymentTermsDays: s.defaultPaymentTermsDays,
      maxRepDiscountPercent: s.maxRepDiscountPercent,
      creditLimitMode: s.creditLimitMode,
      creditGraceDays: s.creditGraceDays,
      allowFreeReturns: s.allowFreeReturns,
      attendanceRequired: s.attendanceRequired,
      companySeesShopData: s.companySeesShopData,
    },
    messaging: {
      smsEnabled: s.smsEnabled,
      smsGrnSent: s.smsGrnSent,
      orderEmailEnabled: s.orderEmailEnabled,
      dailySummaryEmail: s.dailySummaryEmail,
      smsCostPerPart: s.smsCostPerPart,
      smsTemplate: s.smsTemplate,
      smsCreditReminderTemplate: s.smsCreditReminderTemplate,
    },
  };
  return all[section];
}

// ------------------------------------------------------- updates and audit

export type Scalar = string | number | boolean;

/** Firestore field paths for one tab: `name` stays top level, the rest go under settings. */
export function buildUpdate(values: Record<string, Scalar>): Record<string, Scalar> {
  const update: Record<string, Scalar> = {};
  for (const [key, value] of Object.entries(values)) {
    update[key === 'name' ? 'name' : `settings.${key}`] = value;
  }
  return update;
}

export type ValueChanges = {
  old: Record<string, Scalar>;
  new: Record<string, Scalar>;
};

/** Only the fields whose value changed, with their old and new values. */
export function diffValues(
  before: Record<string, Scalar>,
  after: Record<string, Scalar>,
): ValueChanges {
  const changes: ValueChanges = { old: {}, new: {} };
  for (const [key, value] of Object.entries(after)) {
    const previous = before[key];
    if (previous !== value) {
      changes.old[key] = previous ?? '';
      changes.new[key] = value;
    }
  }
  return changes;
}

// --------------------------------------------------------------- numbering

export const NUMBER_PADDING = 6;

/** The counter documents (companies/{id}/counters/{name}) behind each prefix. */
export const COUNTER_KEYS = {
  invoicePrefix: 'invoice',
  orderPrefix: 'order',
  billPrefix: 'bill',
  grnPrefix: 'grn',
} as const;

/** "ORD" and 123 -> "ORD-000123". */
export function formatDocumentNumber(prefixText: string, sequence: number): string {
  return `${prefixText}-${String(sequence).padStart(NUMBER_PADDING, '0')}`;
}
