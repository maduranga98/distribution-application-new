import { describe, expect, it } from 'vitest';
import { ROLES } from './access';
import { ALL_ACTIONS, DASHBOARD_ROLES, PERMISSIONS, can } from './permissions';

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

  it('denies everything without a role', () => {
    for (const action of ALL_ACTIONS) expect(can(null, action)).toBe(false);
  });
});
