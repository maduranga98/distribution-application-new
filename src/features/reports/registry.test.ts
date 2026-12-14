import { describe, expect, it } from 'vitest';
import { COMPANY_MODES, ROLES } from '../../lib/access';
import { findReport, REPORTS, reportsFor } from './registry';

const ids = (role: (typeof ROLES)[number], mode: (typeof COMPANY_MODES)[number]) =>
  reportsFor(role, mode).map((report) => report.id);

describe('report registry', () => {
  it('has unique ids and a title and description for each', () => {
    const seen = new Set<string>();
    for (const report of REPORTS) {
      expect(seen.has(report.id), report.id).toBe(false);
      seen.add(report.id);
      expect(report.titleKey).toBeTruthy();
      expect(report.descriptionKey).toBeTruthy();
    }
  });

  it('finds a report by id and nothing for an unknown id', () => {
    expect(findReport('monthly-sales')?.group).toBe('sales');
    expect(findReport('rep-performance')?.group).toBe('sales');
    expect(findReport('nope')).toBeNull();
    expect(findReport(undefined)).toBeNull();
  });

  it('gives the new reports to owner, manager and distributor only, in both modes', () => {
    for (const mode of COMPANY_MODES) {
      for (const role of ROLES) {
        const allowed = role === 'owner' || role === 'manager' || role === 'distributor';
        expect(ids(role, mode).includes('monthly-sales'), `${role}/${mode} monthly`).toBe(allowed);
        expect(ids(role, mode).includes('rep-performance'), `${role}/${mode} rep`).toBe(allowed);
      }
    }
  });
});

describe('report access by role and mode (snapshot)', () => {
  const table = Object.fromEntries(
    ROLES.flatMap((role) => COMPANY_MODES.map((mode) => [`${role}/${mode}`, ids(role, mode)])),
  );

  it('matches the agreed access', () => {
    expect(table).toMatchInlineSnapshot(`
      {
        "distributor/direct": [
          "monthly-sales",
          "rep-performance",
          "sales-by-product",
          "sales-by-rep",
          "sales-by-route",
          "attendance",
          "collections",
          "expenses",
          "cash-summary",
          "outstanding-ageing",
          "stock-on-hand",
          "stock-valuation",
          "stock-movements",
        ],
        "distributor/principal": [
          "monthly-sales",
          "rep-performance",
          "sales-by-product",
          "sales-by-rep",
          "sales-by-route",
          "attendance",
          "collections",
          "expenses",
          "cash-summary",
          "outstanding-ageing",
          "stock-on-hand",
          "stock-valuation",
          "stock-movements",
          "grn-discrepancies",
          "order-fulfilment",
        ],
        "manager/direct": [
          "monthly-sales",
          "rep-performance",
          "sales-by-product",
          "sales-by-rep",
          "sales-by-route",
          "attendance",
          "collections",
          "expenses",
          "cash-summary",
          "outstanding-ageing",
          "stock-on-hand",
          "stock-valuation",
          "stock-movements",
        ],
        "manager/principal": [
          "sales-by-distributor",
          "monthly-sales",
          "rep-performance",
          "sales-by-product",
          "sales-by-rep",
          "sales-by-route",
          "attendance",
          "collections",
          "expenses",
          "cash-summary",
          "outstanding-ageing",
          "stock-on-hand",
          "stock-valuation",
          "stock-movements",
          "grn-discrepancies",
          "order-fulfilment",
          "sms-summary",
        ],
        "owner/direct": [
          "monthly-sales",
          "rep-performance",
          "sales-by-product",
          "sales-by-rep",
          "sales-by-route",
          "attendance",
          "collections",
          "expenses",
          "cash-summary",
          "outstanding-ageing",
          "stock-on-hand",
          "stock-valuation",
          "stock-movements",
        ],
        "owner/principal": [
          "sales-by-distributor",
          "monthly-sales",
          "rep-performance",
          "sales-by-product",
          "sales-by-rep",
          "sales-by-route",
          "attendance",
          "collections",
          "expenses",
          "cash-summary",
          "outstanding-ageing",
          "stock-on-hand",
          "stock-valuation",
          "stock-movements",
          "grn-discrepancies",
          "order-fulfilment",
          "sms-summary",
        ],
        "rep/direct": [],
        "rep/principal": [],
        "store/direct": [
          "stock-on-hand",
        ],
        "store/principal": [
          "stock-on-hand",
        ],
      }
    `);
  });
});
