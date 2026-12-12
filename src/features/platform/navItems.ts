import type { ComponentType } from 'react';
import type { MessageKey } from '../../lib/i18n';
import { BuildingIcon, PlusIcon, RepsIcon, type IconProps } from '../../ui/icons';

export type PlatformNavItem = {
  to: string;
  titleKey: MessageKey;
  icon: ComponentType<IconProps>;
  /** Whether this item is the current place for a path. */
  match: (pathname: string) => boolean;
};

const CREATE = '/platform/companies/new';

/**
 * The platform sidebar: three places. Switching to a company is an action, not
 * a page. A company's own page and its support view both belong to Companies.
 */
export const PLATFORM_NAV: readonly PlatformNavItem[] = [
  {
    to: '/platform',
    titleKey: 'platform.nav.companies',
    icon: BuildingIcon,
    match: (pathname) =>
      pathname === '/platform' ||
      (pathname.startsWith('/platform/companies/') && pathname !== CREATE) ||
      pathname.startsWith('/platform/support/'),
  },
  {
    to: CREATE,
    titleKey: 'platform.nav.create',
    icon: PlusIcon,
    match: (pathname) => pathname === CREATE,
  },
  {
    to: '/platform/demo',
    titleKey: 'platform.nav.demo',
    icon: BuildingIcon,
    match: (pathname) => pathname === '/platform/demo',
  },
  {
    to: '/platform/users',
    titleKey: 'platform.nav.users',
    icon: RepsIcon,
    match: (pathname) => pathname === '/platform/users',
  },
];
