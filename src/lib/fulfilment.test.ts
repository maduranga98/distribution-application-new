import { describe, expect, it } from 'vitest';
import { averageMinutes, formatDuration, fulfilmentOf } from './fulfilment';
import { parseOrder } from './orders';

const at = (iso: string) => ({ toDate: () => new Date(iso) });

function order(history: { status: string; at: string }[], createdAt = '2026-12-01T04:00:00Z') {
  return parseOrder('o1', {
    orderNo: 'ORD-000001',
    distributorId: 'd1',
    distributorName: 'Kandy Traders',
    status: 'dispatched',
    createdAt: at(createdAt),
    statusHistory: history.map((entry) => ({ status: entry.status, by: 'u', at: at(entry.at) })),
  });
}

describe('fulfilmentOf', () => {
  it('measures placed to dispatched in minutes', () => {
    const row = fulfilmentOf(
      order([
        { status: 'placed', at: '2026-12-01T04:00:00Z' },
        { status: 'accepted', at: '2026-12-01T05:00:00Z' },
        { status: 'dispatched', at: '2026-12-02T07:30:00Z' },
      ]),
    );
    expect(row?.minutes).toBe(27 * 60 + 30);
    expect(row?.orderNo).toBe('ORD-000001');
  });

  it('falls back to the creation time and skips orders never dispatched', () => {
    expect(
      fulfilmentOf(order([{ status: 'dispatched', at: '2026-12-01T06:00:00Z' }]))?.minutes,
    ).toBe(120);
    expect(fulfilmentOf(order([{ status: 'placed', at: '2026-12-01T04:00:00Z' }]))).toBeNull();
  });

  it('skips a dispatch before the order was placed', () => {
    expect(fulfilmentOf(order([{ status: 'dispatched', at: '2026-11-30T00:00:00Z' }]))).toBeNull();
  });
});

describe('durations', () => {
  it('formats minutes in the two largest units', () => {
    expect(formatDuration(12)).toBe('12 m');
    expect(formatDuration(310)).toBe('5 h 10 m');
    expect(formatDuration(3 * 1440 + 125)).toBe('3 d 2 h');
    expect(formatDuration(-4)).toBe('0 m');
  });

  it('averages minutes', () => {
    const rows = [60, 121].map(
      (minutes) => ({ minutes }) as Parameters<typeof averageMinutes>[0][number],
    );
    expect(averageMinutes(rows)).toBe(91);
    expect(averageMinutes([])).toBe(0);
  });
});
