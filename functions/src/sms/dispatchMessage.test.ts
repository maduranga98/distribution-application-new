import { describe, expect, it } from 'vitest';
import { formatColomboDate, renderDispatchSms } from './dispatchMessage';

const facts = {
  distributorName: 'Kandy Traders',
  orderNo: 'ORD-000123',
  billNo: 'DB-000045',
  total: 12_500_050,
  dispatchedAt: new Date('2026-12-11T20:00:00Z'),
  vehicleNo: 'WP CAB-1234',
};

describe('dispatch message', () => {
  it('uses Colombo time for the date', () => {
    // 20:00 UTC is already the 12th in Sri Lanka (UTC+5:30).
    expect(formatColomboDate(facts.dispatchedAt)).toBe('12 Dec 2026');
  });

  it('renders the company template', () => {
    const { text } = renderDispatchSms('{orderNo}/{billNo} {amount} {vehicleNo}', facts);
    expect(text).toBe('ORD-000123/DB-000045 Rs. 125,000.50 WP CAB-1234');
  });

  it('falls back to the default template when none is set', () => {
    const { template, text } = renderDispatchSms('  ', facts);
    expect(template).toContain('{distributorName}');
    expect(text).toContain('Kandy Traders');
    expect(text).not.toContain('{');
  });
});
