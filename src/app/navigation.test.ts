import { describe, expect, it } from 'vitest';
import { ROLES } from '../lib/access';
import { findNavItem, visibleGroups, type NavFlags } from './navigation';

const FLAGS: NavFlags = { companySeesShopData: true };
const PAGES = [
  ['/loading', 'nav.loading'],
  ['/closings', 'nav.closings'],
  ['/market-returns', 'nav.marketReturns'],
  ['/cashbook', 'nav.cashbook'],
] as const;

function paths(role: (typeof ROLES)[number], mode: 'principal' | 'direct'): string[] {
  return visibleGroups(role, mode, FLAGS).flatMap((group) => group.items.map((item) => item.to));
}

describe('distributor operations navigation', () => {
  it('names each page and finds it by path, including sub-paths', () => {
    for (const [to, titleKey] of PAGES) {
      expect(findNavItem(to)?.titleKey).toBe(titleKey);
      expect(findNavItem(`${to}/abc`)?.titleKey).toBe(titleKey);
    }
  });

  it.each(['owner', 'manager', 'distributor'] as const)(
    'shows all four to %s in both modes',
    (role) => {
      for (const mode of ['principal', 'direct'] as const) {
        for (const [to] of PAGES) expect(paths(role, mode)).toContain(to);
      }
    },
  );

  it.each(['store', 'rep'] as const)('hides all four from %s', (role) => {
    for (const mode of ['principal', 'direct'] as const) {
      for (const [to] of PAGES) expect(paths(role, mode)).not.toContain(to);
    }
  });

  it('keeps every nav path unique', () => {
    const all = paths('owner', 'principal');
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('My business navigation', () => {
  it('is the distributor profile, found by path', () => {
    expect(findNavItem('/my-business')?.titleKey).toBe('nav.myBusiness');
    expect(findNavItem('/my-business')?.roles).toEqual(['distributor']);
  });

  it('shows it to a distributor in principal mode only', () => {
    expect(paths('distributor', 'principal')).toContain('/my-business');
    // In direct mode the profile is the company settings page.
    expect(paths('distributor', 'direct')).not.toContain('/my-business');
  });

  it('keeps it away from every other role and mode', () => {
    for (const role of ['owner', 'manager', 'store', 'rep'] as const) {
      for (const mode of ['principal', 'direct'] as const) {
        expect(paths(role, mode)).not.toContain('/my-business');
      }
    }
  });

  it('sits under Master data', () => {
    const group = visibleGroups('distributor', 'principal', FLAGS).find((g) =>
      g.items.some((item) => item.to === '/my-business'),
    );
    expect(group?.labelKey).toBe('nav.group.masterData');
  });
});
