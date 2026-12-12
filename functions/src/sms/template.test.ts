import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SMS_TEMPLATE,
  renderSmsTemplate,
  smsCost,
  smsStats,
  type SmsValues,
} from './template';

const values: SmsValues = {
  distributorName: 'Kandy Traders',
  orderNo: 'ORD-000123',
  billNo: 'DB-000045',
  amount: 'Rs. 125,000.00',
  dispatchDate: '11 Dec 2026',
  vehicleNo: 'WP CAB-1234',
};

describe('renderSmsTemplate', () => {
  it('fills every placeholder', () => {
    expect(renderSmsTemplate(DEFAULT_SMS_TEMPLATE, values)).toBe(
      'Hi Kandy Traders, order ORD-000123 (bill DB-000045, Rs. 125,000.00) leaves on 11 Dec 2026 in vehicle WP CAB-1234.',
    );
  });

  it('leaves unknown placeholders alone and fills repeats', () => {
    expect(renderSmsTemplate('{orderNo} {orderNo} {nope}', values)).toBe(
      'ORD-000123 ORD-000123 {nope}',
    );
  });
});

describe('smsStats', () => {
  it('counts GSM parts at 160 then 153', () => {
    expect(smsStats('')).toEqual({ chars: 0, encoding: 'gsm', parts: 0 });
    expect(smsStats('a'.repeat(160)).parts).toBe(1);
    expect(smsStats('a'.repeat(161)).parts).toBe(2);
    expect(smsStats('a'.repeat(306)).parts).toBe(2);
    expect(smsStats('a'.repeat(307)).parts).toBe(3);
  });

  it('counts Unicode parts at 70 then 67', () => {
    expect(smsStats('අ'.repeat(70))).toEqual({ chars: 70, encoding: 'unicode', parts: 1 });
    expect(smsStats('අ'.repeat(71)).parts).toBe(2);
    expect(smsStats('අ'.repeat(134)).parts).toBe(2);
    expect(smsStats('අ'.repeat(135)).parts).toBe(3);
  });
});

describe('smsCost', () => {
  it('is integer cents per part', () => {
    expect(smsCost(3, 58)).toBe(174);
    expect(smsCost(0, 58)).toBe(0);
  });
});
