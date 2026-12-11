import { describe, expect, it } from 'vitest';
import { canCreateRole, canSetActive, resolveTargetScope, type Caller } from './policy';

const owner: Caller = { uid: 'o1', companyId: 'c1', role: 'owner', distributorId: null };
const manager: Caller = { uid: 'm1', companyId: 'c1', role: 'manager', distributorId: null };
const distributor: Caller = {
  uid: 'd1',
  companyId: 'c1',
  role: 'distributor',
  distributorId: 'dist-a',
};

describe('canCreateRole', () => {
  it('lets only owners create managers', () => {
    expect(canCreateRole('owner', 'manager')).toBe(true);
    expect(canCreateRole('manager', 'manager')).toBe(false);
    expect(canCreateRole('distributor', 'manager')).toBe(false);
  });

  it('lets distributors create reps only', () => {
    expect(canCreateRole('distributor', 'rep')).toBe(true);
    expect(canCreateRole('distributor', 'store')).toBe(false);
    expect(canCreateRole('distributor', 'distributor')).toBe(false);
  });

  it('lets managers create store, distributor and rep users', () => {
    expect(canCreateRole('manager', 'store')).toBe(true);
    expect(canCreateRole('manager', 'distributor')).toBe(true);
    expect(canCreateRole('manager', 'rep')).toBe(true);
  });

  it('gives store and rep callers no creation rights', () => {
    expect(canCreateRole('store', 'rep')).toBe(false);
    expect(canCreateRole('rep', 'rep')).toBe(false);
  });
});

describe('canSetActive', () => {
  it('never allows changing yourself or an owner', () => {
    expect(canSetActive(owner, { uid: 'o1', role: 'owner', distributorId: null })).toBe(false);
    expect(canSetActive(manager, { uid: 'o1', role: 'owner', distributorId: null })).toBe(false);
  });

  it('lets owners manage managers but not managers', () => {
    const target = { uid: 'm2', role: 'manager' as const, distributorId: null };
    expect(canSetActive(owner, target)).toBe(true);
    expect(canSetActive(manager, target)).toBe(false);
  });

  it('limits distributors to reps of their own distributor', () => {
    expect(canSetActive(distributor, { uid: 'r1', role: 'rep', distributorId: 'dist-a' })).toBe(
      true,
    );
    expect(canSetActive(distributor, { uid: 'r2', role: 'rep', distributorId: 'dist-b' })).toBe(
      false,
    );
    expect(canSetActive(distributor, { uid: 's1', role: 'store', distributorId: null })).toBe(
      false,
    );
  });
});

describe('resolveTargetScope', () => {
  it('forces a distributor caller to its own distributor', () => {
    expect(
      resolveTargetScope({
        caller: distributor,
        mode: 'principal',
        role: 'rep',
        distributorId: null,
        vehicleId: 'v1',
      }),
    ).toEqual({ distributorId: 'dist-a', vehicleId: 'v1' });
  });

  it('rejects a distributor caller naming another distributor', () => {
    expect(() =>
      resolveTargetScope({
        caller: distributor,
        mode: 'principal',
        role: 'rep',
        distributorId: 'dist-b',
        vehicleId: null,
      }),
    ).toThrow(/own distributor/);
  });

  it('requires a distributor for reps created by owners in principal mode', () => {
    expect(() =>
      resolveTargetScope({
        caller: owner,
        mode: 'principal',
        role: 'rep',
        distributorId: null,
        vehicleId: null,
      }),
    ).toThrow(/distributor is required/);
  });

  it('defaults to the self distributor in direct mode', () => {
    expect(
      resolveTargetScope({
        caller: owner,
        mode: 'direct',
        role: 'rep',
        distributorId: null,
        vehicleId: null,
      }),
    ).toEqual({ distributorId: 'self', vehicleId: null });
  });

  it('rejects any other distributor in direct mode', () => {
    expect(() =>
      resolveTargetScope({
        caller: owner,
        mode: 'direct',
        role: 'rep',
        distributorId: 'dist-a',
        vehicleId: null,
      }),
    ).toThrow(/self distributor/);
  });

  it('gives managers and store users no distributor or vehicle', () => {
    expect(
      resolveTargetScope({
        caller: owner,
        mode: 'principal',
        role: 'store',
        distributorId: null,
        vehicleId: null,
      }),
    ).toEqual({ distributorId: null, vehicleId: null });
    expect(() =>
      resolveTargetScope({
        caller: owner,
        mode: 'principal',
        role: 'manager',
        distributorId: 'dist-a',
        vehicleId: null,
      }),
    ).toThrow(/cannot have/);
  });

  it('does not allow a vehicle on a distributor user', () => {
    expect(() =>
      resolveTargetScope({
        caller: manager,
        mode: 'principal',
        role: 'distributor',
        distributorId: 'dist-a',
        vehicleId: 'v1',
      }),
    ).toThrow(/vehicle/);
  });
});
