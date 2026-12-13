/**
 * Which tabs of the distributor profile a viewer gets. The registry that holds
 * the tab components lives in src/features/distributors/profileTabs.tsx; this is
 * its pure filter, so it can be tested without any UI.
 */

import type { CompanyMode } from './access';
import type { Action } from './permissions';

/** 'staff' is the company looking at a distributor; 'self' is the distributor itself. */
export type ProfileAudience = 'staff' | 'self';

/** The part of a registry entry that decides whether a tab is shown. */
export type ProfileTabRule = {
  audiences: readonly ProfileAudience[];
  modes: readonly CompanyMode[];
  /** The PERMISSIONS action the viewer's role needs, or null when any role may open it. */
  action: Action | null;
  /** For staff, show the tab only when the company can see distributors' shop data. */
  staffNeedsShopData?: boolean;
};

export type ProfileTabContext = {
  audience: ProfileAudience;
  mode: CompanyMode;
  can: (action: Action) => boolean;
  /** settings.companySeesShopData */
  companySeesShopData: boolean;
};

/** The tabs this viewer may see, in registry order. */
export function filterProfileTabs<T extends ProfileTabRule>(
  tabs: readonly T[],
  context: ProfileTabContext,
): T[] {
  return tabs.filter(
    (tab) =>
      tab.audiences.includes(context.audience) &&
      tab.modes.includes(context.mode) &&
      (tab.action === null || context.can(tab.action)) &&
      (context.audience === 'self' || !tab.staffNeedsShopData || context.companySeesShopData),
  );
}
