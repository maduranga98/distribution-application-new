import { describe, expect, it } from 'vitest';
import { buildCreditOverview } from './creditOverview';
import type { OpenItem } from './ageing';
import type { FollowUp } from './followUps';

const TODAY = '2026-12-13';
const item = (partyId: string, dueDate: string, due: number): OpenItem => ({
  partyId,
  partyName: partyId.toUpperCase(),
  dueDate,
  due,
});

describe('buildCreditOverview', () => {
  it('totals open amounts by ageing bucket', () => {
    const overview = buildCreditOverview({
      items: [
        item('a', '2026-12-20', 100),
        item('a', '2026-12-01', 200),
        item('b', '2026-10-20', 300),
        item('b', '2026-10-01', 400),
        item('c', '2026-07-01', 500),
      ],
      today: TODAY,
      followUps: [],
      held: [],
    });
    expect(overview.buckets).toEqual({
      current: 100,
      d1to30: 200,
      d31to60: 300,
      d61to90: 400,
      over90: 500,
    });
    expect(overview.total).toBe(1500);
    expect(overview.overdue).toBe(1400);
  });

  it('lists the ten shops with the most past due, biggest first, leaving out shops that are only current', () => {
    const items = Array.from({ length: 12 }, (_, i) =>
      item(`s${String(i).padStart(2, '0')}`, '2026-11-01', 100 + i),
    );
    items.push(item('fresh', '2027-01-01', 99999));
    const overview = buildCreditOverview({ items, today: TODAY, followUps: [], held: [] });
    expect(overview.topOverdue).toHaveLength(10);
    expect(overview.topOverdue[0]?.partyId).toBe('s11');
    expect(overview.topOverdue.some((row) => row.partyId === 'fresh')).toBe(false);
  });

  it('lists broken promises newest first and the hold list by balance', () => {
    const promise = (id: string, status: FollowUp['status'], dueDate: string): FollowUp => ({
      id,
      distributorId: 'd1',
      customerId: 'c1',
      type: 'promise',
      dueDate,
      promisedAmount: null,
      promisedDate: dueDate,
      balanceAtPromise: 1,
      status,
      note: '',
      createdBy: 'u',
      createdAt: null,
    });
    const overview = buildCreditOverview({
      items: [],
      today: TODAY,
      followUps: [
        promise('a', 'broken', '2026-12-01'),
        promise('b', 'open', '2026-12-02'),
        promise('c', 'broken', '2026-12-05'),
      ],
      held: [
        { id: 'x', name: 'X', balance: 10, reason: '', since: null },
        { id: 'y', name: 'Y', balance: 90, reason: '', since: null },
      ],
    });
    expect(overview.broken.map((row) => row.id)).toEqual(['c', 'a']);
    expect(overview.held.map((row) => row.id)).toEqual(['y', 'x']);
    expect(overview.total).toBe(0);
  });
});
