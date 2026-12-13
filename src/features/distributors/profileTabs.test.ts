import { describe, expect, it, vi } from 'vitest';
import { filterProfileTabs } from '../../lib/profileTabs';
import { can } from '../../lib/permissions';
import { en } from '../../lib/en';

// The registry imports tab components, which import the Firebase client.
vi.mock('../../firebase', () => ({ auth: {}, db: {}, functions: {}, storage: {} }));

const { PROFILE_TABS } = await import('./profileTabs');

type Role = Parameters<typeof can>[0];

function tabsFor(
  audience: 'staff' | 'self',
  role: Role,
  mode: 'principal' | 'direct' = 'principal',
  companySeesShopData = true,
): string[] {
  return filterProfileTabs(PROFILE_TABS, {
    audience,
    mode,
    can: (action) => can(role, action),
    companySeesShopData,
  }).map((tab) => tab.value);
}

describe('the profile tab registry', () => {
  it('has unique values, English labels and a component for every entry', () => {
    const values = PROFILE_TABS.map((tab) => tab.value);
    expect(new Set(values).size).toBe(values.length);
    for (const tab of PROFILE_TABS) {
      expect(en[tab.labelKey]).toBeTruthy();
      expect(typeof tab.Component).toBe('function');
      expect(tab.audiences.length).toBeGreaterThan(0);
      expect(tab.modes.length).toBeGreaterThan(0);
    }
  });

  it('keeps the tabs and the order staff had before the registry', () => {
    const expected = [
      'overview',
      'orders',
      'bills',
      'payments',
      'customers',
      'loadings',
      'credit',
      'cheques',
      'returns',
      'cashbook',
      'users',
    ];
    expect(tabsFor('staff', 'owner')).toEqual(expected);
    expect(tabsFor('staff', 'manager')).toEqual(expected);
  });

  it('shows staff the customers tab only when the company sees shop data', () => {
    expect(tabsFor('staff', 'owner', 'principal', false)).not.toContain('customers');
    expect(tabsFor('staff', 'owner', 'principal', true)).toContain('customers');
  });

  it('always shows the distributor its own customers tab', () => {
    expect(tabsFor('self', 'distributor', 'principal', false)).toContain('customers');
    expect(tabsFor('self', 'distributor', 'principal', true)).toContain('customers');
  });

  it('gives the distributor the same tabs as staff for its own profile', () => {
    expect(tabsFor('self', 'distributor')).toEqual(tabsFor('staff', 'owner'));
  });

  it('drops orders and bills in direct mode, where there are none', () => {
    const direct = tabsFor('staff', 'owner', 'direct');
    expect(direct).not.toContain('orders');
    expect(direct).not.toContain('bills');
    expect(direct).toContain('payments');
  });

  it('hides tabs from a role without the action', () => {
    // A store user has no payment, customer, loading or user permissions.
    expect(tabsFor('staff', 'store')).toEqual(['overview', 'orders']);
    expect(tabsFor('staff', 'rep')).toEqual([
      'overview',
      'orders',
      'payments',
      'customers',
      'cheques',
    ]);
  });
});
