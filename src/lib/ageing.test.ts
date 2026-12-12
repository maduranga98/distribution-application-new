import { describe, expect, it } from 'vitest';
import { ageParties, bucketOf, daysBetween } from './ageing';

describe('bucketOf', () => {
  it('puts amounts not yet due, and due today, in current', () => {
    expect(bucketOf('2026-12-20', '2026-12-10')).toBe('current');
    expect(bucketOf('2026-12-10', '2026-12-10')).toBe('current');
  });

  it('puts late amounts in 30 day steps', () => {
    expect(bucketOf('2026-12-09', '2026-12-10')).toBe('d1to30');
    expect(bucketOf('2026-11-10', '2026-12-10')).toBe('d1to30');
    expect(bucketOf('2026-11-09', '2026-12-10')).toBe('d31to60');
    expect(bucketOf('2026-10-10', '2026-12-10')).toBe('d61to90');
    expect(bucketOf('2026-09-10', '2026-12-10')).toBe('over90');
  });

  it('counts days across a year end', () => {
    expect(daysBetween('2026-12-31', '2027-01-02')).toBe(2);
  });
});

describe('ageParties', () => {
  const items = [
    { partyId: 'a', partyName: 'Alpha', dueDate: '2026-12-01', due: 100 },
    { partyId: 'a', partyName: 'Alpha', dueDate: '2026-09-01', due: 400 },
    { partyId: 'b', partyName: 'Beta', dueDate: '2026-12-30', due: 900 },
    { partyId: 'c', partyName: 'Gamma', dueDate: '2026-12-01', due: 0 },
  ];

  it('groups per party, largest first, and ignores settled items', () => {
    const rows = ageParties(items, '2026-12-10');
    expect(rows.map((row) => row.partyId)).toEqual(['b', 'a']);
    const alpha = rows[1];
    expect(alpha?.total).toBe(500);
    expect(alpha?.items).toBe(2);
    expect(alpha?.buckets).toEqual({
      current: 0,
      d1to30: 100,
      d31to60: 0,
      d61to90: 0,
      over90: 400,
    });
    expect(alpha?.oldestDays).toBe(100);
    expect(rows[0]?.oldestDays).toBe(0);
  });
});
