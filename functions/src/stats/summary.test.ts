import { describe, expect, it } from 'vitest';
import { buildSummaryEmail, formatCents } from './summary';

describe('formatCents', () => {
  it('formats integer cents', () => {
    expect(formatCents(0)).toBe('Rs. 0.00');
    expect(formatCents(123_456)).toBe('Rs. 1,234.56');
    expect(formatCents(-5)).toBe('-Rs. 0.05');
  });
});

describe('buildSummaryEmail', () => {
  const stats = {
    sales: 1_000_000,
    salesCount: 12,
    returns: 100_000,
    returnsCount: 1,
    cashSales: 400_000,
    creditSales: 600_000,
    collections: 500_000,
    collectionsCash: 300_000,
    collectionsCheque: 150_000,
    collectionsBank: 50_000,
    attendance: 4,
    billed: 2_000_000,
    billedCount: 2,
  };
  const totals = { shopReceivable: 7_000_000, distributorReceivable: 3_000_000 };

  it('lists yesterday’s figures with money formatted', () => {
    const email = buildSummaryEmail({ companyName: 'Ceylon Foods', date: '2026-12-10', mode: 'principal', stats, totals });
    expect(email.subject).toBe('Ceylon Foods: summary for 2026-12-10');
    expect(email.text).toContain('Sales: Rs. 10,000.00 (12 bills)');
    expect(email.text).toContain('Net sales: Rs. 9,000.00');
    expect(email.text).toContain('Billed to distributors: Rs. 20,000.00 (2 bills)');
    expect(email.text).toContain('Distributors owe: Rs. 30,000.00');
    expect(email.html).toContain('<strong>Rs. 9,000.00</strong>');
  });

  it('leaves out the company bills in direct mode', () => {
    const email = buildSummaryEmail({ companyName: 'Solo', date: '2026-12-10', mode: 'direct', stats, totals });
    expect(email.text).not.toContain('Billed to distributors');
    expect(email.text).not.toContain('Distributors owe');
    expect(email.text).toContain('Shops owe: Rs. 70,000.00');
  });

  it('reports zeros for a quiet day and escapes the company name', () => {
    const email = buildSummaryEmail({ companyName: '<b>Tea & Co</b>', date: '2026-12-10', mode: 'direct', stats: undefined, totals: undefined });
    expect(email.text).toContain('Sales: Rs. 0.00 (0 bills)');
    expect(email.html).toContain('&lt;b&gt;Tea &amp; Co&lt;/b&gt;');
    expect(email.html).not.toContain('<b>Tea');
  });
});
