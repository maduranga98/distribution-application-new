import { describe, expect, it } from 'vitest';
import { checkMerge, mergedNote, sortMerged } from './customerMerge';
import { parseCustomer, type Customer } from './customers';

function customer(id: string, overrides: Record<string, unknown> = {}): Customer {
  return parseCustomer(id, {
    code: id.toUpperCase(),
    name: `Shop ${id}`,
    distributorId: 'd1',
    active: true,
    ...overrides,
  });
}

describe('checkMerge', () => {
  it('allows two active customers of the same distributor', () => {
    expect(checkMerge(customer('a'), customer('b'))).toEqual({ ok: true });
  });

  it('refuses merging a customer into itself', () => {
    expect(checkMerge(customer('a'), customer('a'))).toEqual({ ok: false, problem: 'same' });
  });

  it('refuses customers of different distributors', () => {
    expect(checkMerge(customer('a'), customer('b', { distributorId: 'd2' }))).toEqual({
      ok: false,
      problem: 'otherDistributor',
    });
  });

  it('refuses a customer that was already merged away, on either side', () => {
    expect(checkMerge(customer('a', { mergedInto: 'z' }), customer('b'))).toEqual({
      ok: false,
      problem: 'keepMerged',
    });
    expect(checkMerge(customer('a'), customer('b', { mergedInto: 'z' }))).toEqual({
      ok: false,
      problem: 'dropMerged',
    });
  });

  it('refuses to keep an inactive customer', () => {
    expect(checkMerge(customer('a', { active: false }), customer('b'))).toEqual({
      ok: false,
      problem: 'keepInactive',
    });
  });

  it('still lets an inactive duplicate be merged away', () => {
    expect(checkMerge(customer('a'), customer('b', { active: false }))).toEqual({ ok: true });
  });
});

describe('mergedNote', () => {
  it('records which customer was merged in and when', () => {
    expect(mergedNote(customer('b'), '2026-12-11')).toEqual({
      id: 'b',
      code: 'B',
      name: 'Shop b',
      at: '2026-12-11',
    });
  });

  it('sorts notes newest first', () => {
    const list = [
      { id: '1', code: 'A', name: '', at: '2026-01-01' },
      { id: '2', code: 'B', name: '', at: '2026-12-01' },
    ];
    expect(sortMerged(list).map((item) => item.id)).toEqual(['2', '1']);
  });
});
