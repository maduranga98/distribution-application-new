import { describe, expect, it } from 'vitest';
import {
  findUnknownPlaceholders,
  renderSmsTemplate,
  sampleSmsValues,
  smsEncoding,
  smsStats,
} from './sms';

const values = sampleSmsValues({ orderPrefix: 'ORD', billPrefix: 'DB' }, new Date('2026-12-11'));

describe('findUnknownPlaceholders', () => {
  it('accepts every supported placeholder', () => {
    const template = '{distributorName} {orderNo} {billNo} {amount} {dispatchDate} {vehicleNo}';
    expect(findUnknownPlaceholders(template)).toEqual([]);
  });

  it('lists unknown names once', () => {
    expect(findUnknownPlaceholders('{orderNo} {foo} {foo} {}')).toEqual(['foo', '']);
  });
});

describe('renderSmsTemplate', () => {
  it('fills known placeholders and leaves unknown ones visible', () => {
    expect(renderSmsTemplate('Order {orderNo}, bill {billNo}, {nope}', values)).toBe(
      'Order ORD-000123, bill DB-000045, {nope}',
    );
  });

  it('formats the sample amount as LKR', () => {
    expect(values.amount).toBe('Rs. 125,000.00');
    expect(values.dispatchDate).toBe('11 Dec 2026');
  });
});

describe('smsStats', () => {
  it('counts an empty message as zero parts', () => {
    expect(smsStats('')).toMatchObject({ length: 0, parts: 0, remaining: 160 });
  });

  it('fits 160 English characters in one part', () => {
    const stats = smsStats('a'.repeat(160));
    expect(stats).toMatchObject({ encoding: 'gsm', parts: 1, perPart: 160, remaining: 0 });
  });

  it('uses 153 characters per part once English text needs two parts', () => {
    expect(smsStats('a'.repeat(161))).toMatchObject({ parts: 2, perPart: 153, remaining: 145 });
    expect(smsStats('a'.repeat(307)).parts).toBe(3);
  });

  it('switches to 70 characters for Sinhala or other Unicode', () => {
    const sinhala = 'ආයුබෝවන්';
    expect(smsEncoding(sinhala)).toBe('unicode');
    expect(smsStats(sinhala)).toMatchObject({ parts: 1, perPart: 70 });
    expect(smsStats('අ'.repeat(70)).parts).toBe(1);
    expect(smsStats('අ'.repeat(71))).toMatchObject({ parts: 2, perPart: 67 });
  });

  it('treats one Unicode character as making the whole message Unicode', () => {
    expect(smsEncoding('Total Rs. 100 – thanks')).toBe('unicode');
  });
});
