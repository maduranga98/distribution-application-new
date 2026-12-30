import { describe, expect, it } from 'vitest';
import {
  barPercent,
  buildRepPerformance,
  copyFromLastMonth,
  draftFrom,
  emptyDraft,
  parseTarget,
  progressBp,
  readDraft,
  rupeesToCents,
  subjectIdOf,
  subjectTargetId,
  targetId,
  type RepPerformanceInput,
  type Target,
} from './targets';

const target = (repId: string, over: Partial<Target> = {}): Target => ({
  id: targetId(repId, '2026-11'),
  distributorId: 'd1',
  repId,
  month: '2026-11',
  salesTarget: 1_000_000,
  collectionTarget: 800_000,
  visitsTarget: 40,
  note: '',
  ...over,
});

describe('progress arithmetic', () => {
  it('is sales divided by target in basis points, rounded half up', () => {
    expect(progressBp(750_000, 1_000_000)).toBe(7500);
    expect(progressBp(1, 3)).toBe(3333);
    expect(progressBp(2, 3)).toBe(6667);
    expect(progressBp(1_200_000, 1_000_000)).toBe(12_000);
  });

  it('has no progress without a target and none below zero', () => {
    expect(progressBp(500, 0)).toBeNull();
    expect(progressBp(0, 1000)).toBe(0);
  });

  it('fills the bar to 100 at most', () => {
    expect(barPercent(7550)).toBe(75);
    expect(barPercent(12_000)).toBe(100);
    expect(barPercent(null)).toBe(0);
  });
});

describe('ids and parsing', () => {
  it('uses one document per rep and month', () => {
    expect(targetId('rep1', '2026-12')).toBe('rep1_2026-12');
  });
  it('keeps distributor targets apart from rep targets', () => {
    expect(subjectTargetId({ kind: 'distributor', id: 'd1' }, '2026-12')).toBe('dist_d1_2026-12');
    expect(subjectIdOf({ repId: '', distributorId: 'd1' })).toBe('d1');
    expect(subjectIdOf({ repId: 'r1', distributorId: 'd1' })).toBe('r1');
  });
  it('reads a stored target and tolerates junk', () => {
    expect(
      parseTarget('x', { repId: 'r', salesTarget: 5, visitsTarget: 'no' }).visitsTarget,
    ).toBeNull();
    expect(parseTarget('x', null).salesTarget).toBe(0);
  });
});

describe('rupeesToCents and readDraft', () => {
  it('converts typed rupees without floats', () => {
    expect(rupeesToCents('1,500.5')).toBe(150_050);
    expect(rupeesToCents('0.07')).toBe(7);
    expect(rupeesToCents('')).toBe(0);
    expect(rupeesToCents('12.345')).toBeNull();
    expect(rupeesToCents('-5')).toBeNull();
  });

  it('treats a blank row as empty and rejects bad numbers', () => {
    expect(readDraft(emptyDraft('r'))).toEqual({ ok: true, empty: true });
    expect(readDraft({ ...emptyDraft('r'), sales: 'abc' })).toEqual({
      ok: false,
      error: 'invalid_amount',
    });
    expect(readDraft({ ...emptyDraft('r'), sales: '10', visits: '2.5' })).toEqual({
      ok: false,
      error: 'invalid_visits',
    });
    expect(readDraft({ ...emptyDraft('r'), sales: '10', collection: '5', visits: '3' })).toEqual({
      ok: true,
      empty: false,
      fields: { salesTarget: 1000, collectionTarget: 500, visitsTarget: 3, note: '' },
    });
  });
});

describe('copyFromLastMonth', () => {
  const last = [target('a'), target('b', { salesTarget: 200_050, visitsTarget: null })];

  it('fills empty rows and keeps typed ones unless told to overwrite', () => {
    const current = new Map([['b', { ...emptyDraft('b'), sales: '999' }]]);
    const kept = copyFromLastMonth(['a', 'b', 'c'], last, current, false);
    expect(kept.get('a')?.sales).toBe('10000');
    expect(kept.get('b')?.sales).toBe('999');
    expect(kept.get('c')).toEqual(emptyDraft('c'));
    const over = copyFromLastMonth(['a', 'b', 'c'], last, current, true);
    expect(over.get('b')?.sales).toBe('2000.50');
    expect(over.get('b')?.visits).toBe('');
  });

  it('round trips a stored target through a draft', () => {
    expect(draftFrom(target('a')).collection).toBe('8000');
  });
});

describe('buildRepPerformance', () => {
  const input = (
    repId: string,
    sales: number,
    over: Partial<RepPerformanceInput> = {},
  ): RepPerformanceInput => ({
    repId,
    name: repId.toUpperCase(),
    distributorId: 'd1',
    distributorName: 'D1',
    sales,
    collections: 0,
    billsCount: 0,
    returns: 0,
    marketReturns: 0,
    attendanceDays: 0,
    shopsVisited: 0,
    ...over,
  });

  it('matches progress to sales divided by target and averages the bill', () => {
    const rows = buildRepPerformance(
      [input('a', 750_000, { billsCount: 3, collections: 400_000, shopsVisited: 30 })],
      [target('a')],
    );
    const row = rows[0];
    expect(row?.salesProgressBp).toBe(7500);
    expect(row?.collectionProgressBp).toBe(5000);
    expect(row?.visitsProgressBp).toBe(7500);
    expect(row?.averageBill).toBe(250_000);
  });

  it('ranks by sales with ties sharing a rank and reps without a target showing none', () => {
    const rows = buildRepPerformance(
      [input('a', 500), input('b', 900), input('c', 500), input('d', 100)],
      [target('b')],
    );
    expect(rows.map((r) => [r.repId, r.rank])).toEqual([
      ['b', 1],
      ['a', 2],
      ['c', 2],
      ['d', 4],
    ]);
    expect(rows.find((r) => r.repId === 'a')?.salesProgressBp).toBeNull();
  });
});
