import { describe, expect, it } from 'vitest';
import { formatCents, noticeEmail, noticeSms, type NoticeFacts } from './notice';

const facts: NoticeFacts = {
  billNo: 'DB-000045',
  orderNo: 'ORD-000123',
  companyName: 'Ceylon Foods',
  distributorName: 'Kandy Traders',
  total: 123_456_789,
  issueDate: '2026-12-11',
  dueDate: '2027-01-10',
};

describe('bill notices', () => {
  it('formats cents without floats', () => {
    expect(formatCents(0)).toBe('Rs. 0.00');
    expect(formatCents(5)).toBe('Rs. 0.05');
    expect(formatCents(123_456)).toBe('Rs. 1,234.56');
    expect(formatCents(123_456_789)).toBe('Rs. 1,234,567.89');
    expect(formatCents(-250)).toBe('-Rs. 2.50');
  });

  it('writes the email', () => {
    const email = noticeEmail(facts);
    expect(email.subject).toBe('Bill DB-000045 from Ceylon Foods');
    expect(email.text).toContain('Bill: DB-000045');
    expect(email.text).toContain('Order: ORD-000123');
    expect(email.text).toContain('Total: Rs. 1,234,567.89');
    expect(email.text).toContain('Due: 2027-01-10');
  });

  it('leaves the order line out of a bill that has no order', () => {
    expect(noticeEmail({ ...facts, orderNo: '' }).text).not.toContain('Order:');
  });

  it('writes a short SMS', () => {
    expect(noticeSms(facts)).toBe('Bill DB-000045: Rs. 1,234,567.89, due 2027-01-10. Ceylon Foods');
  });
});
