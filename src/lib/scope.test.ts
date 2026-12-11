import { describe, expect, it } from 'vitest';
import { filterToScope, inScope, scopeDistributorId, scopeFor, scopeKey } from './scope';

describe('scopeFor', () => {
  it('gives owners, managers and store users the whole company', () => {
    for (const role of ['owner', 'manager', 'store'] as const) {
      expect(scopeFor(role, null)).toEqual({ kind: 'company' });
    }
  });

  it('ties a distributor and a rep to the distributor in their claims', () => {
    expect(scopeFor('distributor', 'd1')).toEqual({ kind: 'distributor', distributorId: 'd1' });
    expect(scopeFor('rep', 'd1')).toEqual({ kind: 'distributor', distributorId: 'd1' });
  });

  it('gives a distributor without the claim no scope at all', () => {
    expect(scopeFor('distributor', null)).toBeNull();
    expect(scopeFor('distributor', '')).toBeNull();
  });
});

describe('scope helpers', () => {
  it('names the distributor to filter by', () => {
    expect(scopeDistributorId({ kind: 'company' })).toBeNull();
    expect(scopeDistributorId({ kind: 'distributor', distributorId: 'd1' })).toBe('d1');
  });

  it('builds distinct keys', () => {
    expect(scopeKey({ kind: 'company' })).not.toBe(
      scopeKey({ kind: 'distributor', distributorId: 'd1' }),
    );
    expect(scopeKey({ kind: 'distributor', distributorId: 'd1' })).not.toBe(
      scopeKey({ kind: 'distributor', distributorId: 'd2' }),
    );
  });

  it('never lets one distributor see another distributor’s reps', () => {
    const reps = [
      { id: 'a', distributorId: 'd1' },
      { id: 'b', distributorId: 'd2' },
      { id: 'c', distributorId: null },
    ];
    const scope = { kind: 'distributor', distributorId: 'd1' } as const;
    expect(filterToScope(scope, reps).map((rep) => rep.id)).toEqual(['a']);
    expect(inScope(scope, { distributorId: 'd2' })).toBe(false);
    expect(filterToScope({ kind: 'company' }, reps)).toHaveLength(3);
  });
});
