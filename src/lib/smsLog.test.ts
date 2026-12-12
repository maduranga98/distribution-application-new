import { describe, expect, it } from 'vitest';
import {
  NO_SMS_FILTERS,
  canResend,
  filterSms,
  hasSmsFilters,
  parseSmsLog,
  smsCsv,
  summarizeSms,
  type SmsLogEntry,
} from './smsLog';

function entry(patch: Partial<SmsLogEntry>): SmsLogEntry {
  return parseSmsLog(patch.id ?? 'x', { ...patch });
}

const rows = [
  entry({ id: '1', status: 'sent', parts: 1, cost: 58, distributorId: 'd1' }),
  entry({ id: '2', status: 'delivered', parts: 2, cost: 116, distributorId: 'd2' }),
  entry({ id: '3', status: 'failed', parts: 1, cost: 0, distributorId: 'd1' }),
  entry({ id: '4', status: 'queued', parts: 3, cost: 0, distributorId: 'd1' }),
];

describe('parseSmsLog', () => {
  it('survives garbage', () => {
    expect(parseSmsLog('a', null)).toMatchObject({ status: 'queued', parts: 0, kind: 'dispatch' });
    expect(parseSmsLog('a', { status: 'weird', parts: 1.5 })).toMatchObject({
      status: 'queued',
      parts: 0,
    });
  });
});

describe('filterSms', () => {
  it('filters by status and distributor', () => {
    expect(hasSmsFilters(NO_SMS_FILTERS)).toBe(false);
    expect(filterSms(rows, NO_SMS_FILTERS)).toHaveLength(4);
    expect(filterSms(rows, { status: 'failed', distributorId: '' }).map((r) => r.id)).toEqual([
      '3',
    ]);
    expect(filterSms(rows, { status: '', distributorId: 'd1' }).map((r) => r.id)).toEqual([
      '1',
      '3',
      '4',
    ]);
    expect(filterSms(rows, { status: 'sent', distributorId: 'd2' })).toEqual([]);
  });
});

describe('summarizeSms', () => {
  it('adds parts and cents of messages that were sent, not failures or queued ones', () => {
    expect(summarizeSms(rows)).toEqual({ messages: 2, parts: 3, cost: 174, failed: 1 });
    expect(summarizeSms([])).toEqual({ messages: 0, parts: 0, cost: 0, failed: 0 });
  });
});

describe('canResend', () => {
  it('is only for failed messages', () => {
    expect(rows.map(canResend)).toEqual([false, false, true, false]);
  });
});

describe('smsCsv', () => {
  it('writes a header and one line per message with cost as a decimal', () => {
    const lines = smsCsv([rows[1] as SmsLogEntry], (key) => key);
    expect(lines).toHaveLength(2);
    expect(lines[0]?.[0]).toBe('smsExport.date');
    expect(lines[1]).toContain('1.16');
    expect(lines[1]).toContain('sms.status.delivered');
  });
});
