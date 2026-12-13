import { describe, expect, it } from 'vitest';
import { ROLES } from './access';
import { can } from './permissions';
import { filterProfileTabs, type ProfileTabContext, type ProfileTabRule } from './profileTabs';

const BOTH = ['staff', 'self'] as const;
const ALL_MODES = ['principal', 'direct'] as const;

const TABS = [
  { value: 'a', audiences: BOTH, modes: ALL_MODES, action: null },
  { value: 'b', audiences: BOTH, modes: ['principal'], action: 'order.read' },
  { value: 'c', audiences: ['staff'], modes: ALL_MODES, action: 'report.read' },
  { value: 'd', audiences: ['self'], modes: ALL_MODES, action: 'distributor.updateContact' },
  { value: 'e', audiences: BOTH, modes: ALL_MODES, action: null, staffNeedsShopData: true },
] as const satisfies readonly (ProfileTabRule & { value: string })[];

function ctx(over: Partial<ProfileTabContext> = {}): ProfileTabContext {
  return {
    audience: 'staff',
    mode: 'principal',
    can: () => true,
    companySeesShopData: true,
    ...over,
  };
}

const values = (over: Partial<ProfileTabContext>) =>
  filterProfileTabs(TABS, ctx(over)).map((tab) => tab.value);

describe('filterProfileTabs', () => {
  it('filters by audience', () => {
    expect(values({ audience: 'staff' })).toEqual(['a', 'b', 'c', 'e']);
    expect(values({ audience: 'self' })).toEqual(['a', 'b', 'd', 'e']);
  });

  it('filters by company mode', () => {
    expect(values({ mode: 'direct' })).toEqual(['a', 'c', 'e']);
  });

  it('filters by permission, and never needs one for an action of null', () => {
    expect(values({ can: () => false })).toEqual(['a', 'e']);
    expect(values({ can: (action) => action === 'report.read' })).toEqual(['a', 'c', 'e']);
  });

  it('hides a shop-data tab from staff unless the company may see shops, but not from self', () => {
    expect(values({ companySeesShopData: false })).toEqual(['a', 'b', 'c']);
    expect(values({ audience: 'self', companySeesShopData: false })).toEqual(['a', 'b', 'd', 'e']);
  });

  it('uses the real permission table for a role', () => {
    const forRole = (role: (typeof ROLES)[number]) =>
      filterProfileTabs(TABS, ctx({ can: (action) => can(role, action) })).map((tab) => tab.value);
    expect(forRole('owner')).toEqual(['a', 'b', 'c', 'e']);
    expect(forRole('rep')).toEqual(['a', 'b', 'e']);
    expect(
      filterProfileTabs(
        TABS,
        ctx({ audience: 'self', can: (action) => can('distributor', action) }),
      ).map((tab) => tab.value),
    ).toEqual(['a', 'b', 'd', 'e']);
  });

  it('keeps registry order and does not change the input', () => {
    const before = [...TABS];
    filterProfileTabs(TABS, ctx());
    expect([...TABS]).toEqual(before);
  });
});
