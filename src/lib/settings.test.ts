import { describe, expect, it } from 'vitest';
import {
  FIXED_NUMBERING,
  SECTION_SCHEMAS,
  SETTINGS_DEFAULTS,
  buildUpdate,
  diffValues,
  formatDocumentNumber,
  messagingSchema,
  numberingSchema,
  parseCompanyDoc,
  salesSchema,
  sectionValues,
  stockSchema,
} from './settings';

describe('parseCompanyDoc', () => {
  it('fills defaults for a bare company document', () => {
    const doc = parseCompanyDoc({ name: 'Acme' });
    expect(doc.name).toBe('Acme');
    expect(doc.invoicePrefix).toBe('INV');
    expect(doc.settings).toEqual(SETTINGS_DEFAULTS);
  });

  it('keeps stored values and ignores malformed ones', () => {
    const doc = parseCompanyDoc({
      name: 'Acme',
      settings: {
        mode: 'direct',
        vatRate: 15,
        lowStockThreshold: 2.5,
        creditLimitMode: 'maybe',
        orderPrefix: '',
        smsEnabled: 'yes',
      },
    });
    expect(doc.settings.mode).toBe('direct');
    expect(doc.settings.vatRate).toBe(15);
    expect(doc.settings.lowStockThreshold).toBe(10);
    expect(doc.settings.creditLimitMode).toBe('warn');
    expect(doc.settings.orderPrefix).toBe('ORD');
    expect(doc.settings.smsEnabled).toBe(false);
    expect(doc.settings.smsGrnSent).toBe(false);
    expect(doc.settings.smsCostPerPart).toBe(58);
  });

  it('survives garbage input', () => {
    expect(parseCompanyDoc(null).settings).toEqual(SETTINGS_DEFAULTS);
    expect(parseCompanyDoc({ settings: [] }).name).toBe('');
  });
});

describe('every tab validates the stored defaults', () => {
  it('accepts values read from an empty company', () => {
    const doc = parseCompanyDoc({ name: 'Acme' });
    for (const [section, schema] of Object.entries(SECTION_SCHEMAS)) {
      const values = sectionValues(section as keyof typeof SECTION_SCHEMAS, doc);
      expect(schema.safeParse(values).success, section).toBe(true);
    }
  });
});

describe('numberingSchema', () => {
  const valid = { orderPrefix: ' ord ', billPrefix: 'DB', grnPrefix: 'GRN' };

  it('trims and upper-cases prefixes', () => {
    const result = numberingSchema.parse(valid);
    expect(result.orderPrefix).toBe('ORD');
    expect(result.billPrefix).toBe('DB');
  });

  it('rejects bad characters, empty and over-long prefixes', () => {
    expect(numberingSchema.safeParse({ ...valid, orderPrefix: 'O-1' }).success).toBe(false);
    expect(numberingSchema.safeParse({ ...valid, orderPrefix: '' }).success).toBe(false);
    expect(numberingSchema.safeParse({ ...valid, orderPrefix: 'ABCDEF' }).success).toBe(false);
    expect(numberingSchema.safeParse({ ...valid, orderPrefix: '1ORD' }).success).toBe(false);
  });

  it('rejects two documents sharing a prefix', () => {
    const result = numberingSchema.safeParse({ ...valid, grnPrefix: 'DB' });
    expect(result.success).toBe(false);
    const fields = result.error?.issues.map((issue) => issue.path[0]);
    expect(fields).toEqual(expect.arrayContaining(['billPrefix', 'grnPrefix']));
  });

  it('refuses an editable prefix that a fixed one already uses', () => {
    for (const prefix of ['LD', 'CL', 'CN', 'CCN', 'DEP', 'EXP']) {
      const result = numberingSchema.safeParse({ ...valid, orderPrefix: prefix });
      expect(result.success, prefix).toBe(false);
    }
  });
});

describe('FIXED_NUMBERING', () => {
  it('lists the six fixed prefixes with distinct counters and prefixes', () => {
    expect(FIXED_NUMBERING.map((entry) => [entry.counter, entry.prefix])).toEqual([
      ['loading', 'LD'],
      ['claim', 'CL'],
      ['creditNote', 'CN'],
      ['shopCreditNote', 'CCN'],
      ['deposit', 'DEP'],
      ['expense', 'EXP'],
    ]);
    expect(new Set(FIXED_NUMBERING.map((entry) => entry.prefix)).size).toBe(6);
  });

  it('formats the next number like the editable prefixes', () => {
    expect(formatDocumentNumber('CCN', 1)).toBe('CCN-000001');
  });

  it('never collides with the default editable prefixes', () => {
    const defaults = [
      SETTINGS_DEFAULTS.orderPrefix,
      SETTINGS_DEFAULTS.billPrefix,
      SETTINGS_DEFAULTS.grnPrefix,
    ];
    for (const entry of FIXED_NUMBERING) expect(defaults).not.toContain(entry.prefix);
  });
});

describe('stockSchema and salesSchema', () => {
  it('requires whole numbers in range', () => {
    const base = { allowNegativeStock: false, lowStockThreshold: 5, stockAdjustApprovalValue: 0 };
    expect(stockSchema.safeParse(base).success).toBe(true);
    expect(stockSchema.safeParse({ ...base, lowStockThreshold: -1 }).success).toBe(false);
    expect(stockSchema.safeParse({ ...base, lowStockThreshold: 1.5 }).success).toBe(false);
    expect(stockSchema.safeParse({ ...base, lowStockThreshold: Number.NaN }).success).toBe(false);
    expect(stockSchema.safeParse({ ...base, stockAdjustApprovalValue: 500_000 }).success).toBe(
      true,
    );
    expect(stockSchema.safeParse({ ...base, stockAdjustApprovalValue: -1 }).success).toBe(false);
    expect(stockSchema.safeParse({ ...base, stockAdjustApprovalValue: 10.5 }).success).toBe(false);
  });

  it('keeps VAT and discount between 0 and 100', () => {
    const base = {
      vatRate: 18,
      defaultPaymentTermsDays: 30,
      maxRepDiscountPercent: 5,
      creditLimitMode: 'warn',
      creditGraceDays: 0,
      allowFreeReturns: false,
      attendanceRequired: true,
      companySeesShopData: true,
    };
    expect(salesSchema.safeParse(base).success).toBe(true);
    expect(salesSchema.safeParse({ ...base, vatRate: 101 }).success).toBe(false);
    expect(salesSchema.safeParse({ ...base, vatRate: 17.5 }).success).toBe(false);
    expect(salesSchema.safeParse({ ...base, defaultPaymentTermsDays: 366 }).success).toBe(false);
    expect(salesSchema.safeParse({ ...base, creditLimitMode: 'ignore' }).success).toBe(false);
  });

  it('keeps the credit grace days a whole number from 0 to 365', () => {
    const base = {
      vatRate: 18,
      defaultPaymentTermsDays: 30,
      maxRepDiscountPercent: 5,
      creditLimitMode: 'warn',
      allowFreeReturns: false,
      attendanceRequired: true,
      companySeesShopData: true,
    };
    expect(salesSchema.safeParse({ ...base, creditGraceDays: 7 }).success).toBe(true);
    expect(salesSchema.safeParse({ ...base, creditGraceDays: -1 }).success).toBe(false);
    expect(salesSchema.safeParse({ ...base, creditGraceDays: 366 }).success).toBe(false);
    expect(salesSchema.safeParse({ ...base, creditGraceDays: 1.5 }).success).toBe(false);
  });
});

describe('messagingSchema', () => {
  it('rejects unknown placeholders', () => {
    const result = messagingSchema.safeParse({
      smsEnabled: false,
      smsGrnSent: false,
      orderEmailEnabled: false,
      dailySummaryEmail: false,
      smsCostPerPart: 58,
      smsTemplate: 'Hi {name}',
      smsCreditReminderTemplate: '',
    });
    expect(result.success).toBe(false);
  });

  it('keeps the cost per part a whole number of cents', () => {
    const base = {
      smsEnabled: false,
      smsGrnSent: false,
      orderEmailEnabled: false,
      dailySummaryEmail: false,
      smsTemplate: '',
      smsCreditReminderTemplate: '',
    };
    expect(messagingSchema.safeParse({ ...base, smsCostPerPart: 58 }).success).toBe(true);
    expect(messagingSchema.safeParse({ ...base, smsCostPerPart: 0.58 }).success).toBe(false);
    expect(messagingSchema.safeParse({ ...base, smsCostPerPart: -1 }).success).toBe(false);
  });

  it('needs a template only when SMS is on', () => {
    expect(
      messagingSchema.safeParse({
        smsEnabled: false,
        smsGrnSent: false,
        orderEmailEnabled: false,
        dailySummaryEmail: false,
        smsCostPerPart: 58,
        smsTemplate: '',
        smsCreditReminderTemplate: '',
      }).success,
    ).toBe(true);
    expect(
      messagingSchema.safeParse({
        smsEnabled: true,
        smsGrnSent: false,
        orderEmailEnabled: false,
        dailySummaryEmail: false,
        smsCostPerPart: 58,
        smsTemplate: '  ',
        smsCreditReminderTemplate: '',
      }).success,
    ).toBe(false);
  });
});

describe('buildUpdate and diffValues', () => {
  it('keeps name top level and puts the rest under settings', () => {
    expect(buildUpdate({ name: 'Acme', phone: '0112345678' })).toEqual({
      name: 'Acme',
      'settings.phone': '0112345678',
    });
  });

  it('reports only changed fields', () => {
    const changes = diffValues(
      { vatRate: 18, allowFreeReturns: false },
      { vatRate: 15, allowFreeReturns: false },
    );
    expect(changes).toEqual({ old: { vatRate: 18 }, new: { vatRate: 15 } });
  });

  it('reports nothing when nothing changed', () => {
    expect(diffValues({ a: 1 }, { a: 1 })).toEqual({ old: {}, new: {} });
  });
});

describe('formatDocumentNumber', () => {
  it('pads to six digits', () => {
    expect(formatDocumentNumber('ORD', 123)).toBe('ORD-000123');
    expect(formatDocumentNumber('DB', 1)).toBe('DB-000001');
  });
});

describe('companySeesShopData', () => {
  it('defaults to true and reads a stored false', () => {
    expect(parseCompanyDoc({ settings: {} }).settings.companySeesShopData).toBe(true);
    expect(
      parseCompanyDoc({ settings: { companySeesShopData: false } }).settings.companySeesShopData,
    ).toBe(false);
  });
});
