import { describe, expect, it } from 'vitest';
import { ROLES } from './access';
import {
  creatorDistributorId,
  customerAccess,
  customerQueryScope,
  requestDistributorId,
} from './customerAccess';
import { filterToScope, inScope, scopeFor } from './scope';

describe('customerAccess', () => {
  it('lets a distributor do everything with its own customers', () => {
    for (const mode of ['principal', 'direct'] as const) {
      expect(customerAccess('distributor', mode, false)).toEqual({
        module: true,
        viewList: true,
        write: true,
        approve: true,
      });
    }
  });

  it('gives the company a read-only view in principal mode when settings allow it', () => {
    expect(customerAccess('owner', 'principal', true)).toEqual({
      module: true,
      viewList: true,
      write: false,
      approve: false,
    });
    expect(customerAccess('manager', 'principal', true)).toEqual({
      module: true,
      viewList: true,
      write: false,
      approve: true,
    });
  });

  it('hides the module from the owner in principal mode when shop data is off', () => {
    const owner = customerAccess('owner', 'principal', false);
    expect(owner.module).toBe(false);
    expect(owner.viewList).toBe(false);
    expect(owner.write).toBe(false);
  });

  it('keeps only the approval queue for a manager when shop data is off', () => {
    const manager = customerAccess('manager', 'principal', false);
    expect(manager).toEqual({ module: true, viewList: false, write: false, approve: true });
  });

  it('lets owner and manager manage shops in direct mode whatever the setting says', () => {
    for (const role of ['owner', 'manager'] as const) {
      for (const sees of [true, false]) {
        const access = customerAccess(role, 'direct', sees);
        expect(access.write).toBe(true);
        expect(access.module).toBe(true);
      }
    }
  });

  it('gives store and rep nothing', () => {
    for (const role of ['store', 'rep'] as const) {
      expect(customerAccess(role, 'principal', true).module).toBe(false);
      expect(customerAccess(role, 'direct', true).write).toBe(false);
    }
  });

  it('never lets a role write in principal mode except a distributor', () => {
    for (const role of ROLES) {
      expect(customerAccess(role, 'principal', true).write).toBe(role === 'distributor');
    }
  });
});

describe('creatorDistributorId', () => {
  it('uses the distributor claim for a distributor', () => {
    expect(creatorDistributorId('distributor', 'principal', 'd1')).toBe('d1');
    expect(creatorDistributorId('distributor', 'principal', null)).toBeNull();
  });

  it('uses self for company staff in direct mode, whatever claim they carry', () => {
    expect(creatorDistributorId('owner', 'direct', null)).toBe('self');
    expect(creatorDistributorId('manager', 'direct', 'd9')).toBe('self');
  });

  it('gives company staff nothing in principal mode', () => {
    expect(creatorDistributorId('owner', 'principal', null)).toBeNull();
    expect(creatorDistributorId('manager', 'principal', 'd1')).toBeNull();
  });

  it('gives roles that cannot create shops nothing', () => {
    expect(creatorDistributorId('rep', 'principal', 'd1')).toBeNull();
    expect(creatorDistributorId('store', 'direct', null)).toBeNull();
  });
});

describe('customerQueryScope', () => {
  it('pins a distributor to its own claim and ignores any filter', () => {
    expect(customerQueryScope('distributor', 'd1', 'd2')).toEqual({
      kind: 'distributor',
      distributorId: 'd1',
    });
  });

  it('refuses a distributor with no claim', () => {
    expect(customerQueryScope('distributor', null, '')).toBeNull();
  });

  it('gives company staff the whole company, or one distributor when filtered', () => {
    expect(customerQueryScope('owner', null, '')).toEqual({ kind: 'company' });
    expect(customerQueryScope('manager', null, 'd2')).toEqual({
      kind: 'distributor',
      distributorId: 'd2',
    });
  });
});

describe('requestDistributorId', () => {
  it('lets company staff approve any distributor’s request', () => {
    expect(requestDistributorId({ kind: 'company' }, { distributorId: 'd1' })).toBe('d1');
  });

  it('lets a distributor approve only its own requests', () => {
    const scope = scopeFor('distributor', 'd1');
    expect(requestDistributorId(scope, { distributorId: 'd1' })).toBe('d1');
    expect(requestDistributorId(scope, { distributorId: 'd2' })).toBeNull();
  });

  it('refuses a request without a distributor or a missing scope', () => {
    expect(requestDistributorId({ kind: 'company' }, { distributorId: '' })).toBeNull();
    expect(requestDistributorId(null, { distributorId: 'd1' })).toBeNull();
  });
});

describe('customers are scoped to their distributor', () => {
  const customers = [
    { id: 'c1', distributorId: 'd1' },
    { id: 'c2', distributorId: 'd2' },
    { id: 'c3', distributorId: 'd1' },
    { id: 'c4', distributorId: null },
  ];

  it('keeps only the distributor’s own customers', () => {
    const scope = scopeFor('distributor', 'd1');
    expect(scope).not.toBeNull();
    if (!scope) return;
    expect(filterToScope(scope, customers).map((c) => c.id)).toEqual(['c1', 'c3']);
    expect(inScope(scope, { distributorId: 'd2' })).toBe(false);
  });

  it('lets company staff see them all', () => {
    const scope = scopeFor('owner', null);
    expect(scope).toEqual({ kind: 'company' });
    if (!scope) return;
    expect(filterToScope(scope, customers)).toHaveLength(4);
  });

  it('gives a distributor without a claim no scope, so nothing is queried', () => {
    expect(scopeFor('distributor', null)).toBeNull();
  });
});
