import { describe, expect, it } from 'vitest';
import { ROLES } from './access';
import { ALL_ACTIONS, DASHBOARD_ROLES, PERMISSIONS, can, type Action } from './permissions';

describe('permissions table', () => {
  it('has an entry for every role', () => {
    expect(Object.keys(PERMISSIONS).sort()).toEqual([...ROLES].sort());
  });

  it('lists no action twice for a role', () => {
    for (const role of ROLES) {
      expect(new Set(PERMISSIONS[role]).size).toBe(PERMISSIONS[role].length);
    }
  });

  it('keeps reps out of the dashboard', () => {
    expect(DASHBOARD_ROLES).toEqual(['owner', 'manager', 'store', 'distributor']);
    expect(can('rep', 'dashboard.open')).toBe(false);
  });

  it('lets only owners create managers', () => {
    const allowed = ROLES.filter((role) => can(role, 'user.createManager'));
    expect(allowed).toEqual(['owner']);
  });

  it('lets only owner and manager write master data', () => {
    expect(ROLES.filter((role) => can(role, 'masterData.write'))).toEqual(['owner', 'manager']);
  });

  it('gives a rep create-only access to facts and no advance or approve rights', () => {
    expect(can('rep', 'invoice.create')).toBe(true);
    expect(can('rep', 'order.advance')).toBe(false);
    expect(can('rep', 'grn.approve')).toBe(false);
  });

  it('lets only company staff send and cancel GRNs, and only the distributor receive them', () => {
    expect(ROLES.filter((role) => can(role, 'grn.send'))).toEqual(['owner', 'manager', 'store']);
    expect(ROLES.filter((role) => can(role, 'grn.cancel'))).toEqual(['owner', 'manager', 'store']);
    expect(ROLES.filter((role) => can(role, 'grn.approve'))).toEqual(['distributor']);
    expect(ROLES.filter((role) => can(role, 'grn.reject'))).toEqual(['distributor']);
  });

  describe('distributor operations', () => {
    const whoCan = (action: Action) => ROLES.filter((role) => can(role, action));

    it('lets owner, manager and distributor adjust stock, with store as before', () => {
      expect(whoCan('stock.adjust')).toEqual(['owner', 'manager', 'store', 'distributor']);
    });

    it.each([
      ['loading.read', ['owner', 'manager', 'distributor']],
      ['loading.write', ['distributor']],
      ['loading.post', ['owner', 'manager', 'distributor']],
      ['loading.cancel', ['owner', 'manager', 'distributor']],
      ['closing.read', ['owner', 'manager', 'distributor']],
      ['closing.review', ['owner', 'manager', 'distributor']],
      ['credit.manage', ['owner', 'manager', 'distributor']],
      ['cheque.deposit', ['owner', 'manager', 'distributor']],
      ['marketReturn.read', ['owner', 'manager', 'distributor']],
      ['marketReturn.inspect', ['distributor']],
      ['claim.submit', ['distributor']],
      ['claim.decide', ['owner', 'manager']],
      ['cashbook.read', ['owner', 'manager', 'distributor']],
      ['cashbook.write', ['distributor']],
      ['target.write', ['owner', 'manager']],
    ] as const)('grants %s to %j only', (action, roles) => {
      expect(whoCan(action)).toEqual(roles);
    });

    it('keeps reps and store users out of all of them', () => {
      for (const action of [
        'loading.read',
        'closing.read',
        'credit.manage',
        'cheque.deposit',
        'marketReturn.read',
        'cashbook.read',
        'claim.submit',
        'target.write',
      ] as const) {
        expect(can('rep', action)).toBe(false);
        expect(can('store', action)).toBe(false);
      }
    });
  });

  it('lets only a distributor edit its own contact details', () => {
    expect(ROLES.filter((role) => can(role, 'distributor.updateContact'))).toEqual(['distributor']);
  });

  it('denies everything without a role', () => {
    for (const action of ALL_ACTIONS) expect(can(null, action)).toBe(false);
  });
});
