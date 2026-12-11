import type { ComponentType, SVGProps } from 'react';
import type { MessageKey } from '../lib/i18n';
import { BillsIcon, CustomersIcon, HomeIcon, MoreIcon } from '../ui/icons';

export type ModuleLink = { to: string; labelKey: MessageKey };

/** Modules reachable from the More tab and the top-bar menu. */
export const MODULE_LINKS: readonly ModuleLink[] = [
  { to: '/payments', labelKey: 'nav.payments' },
  { to: '/attendance', labelKey: 'nav.attendance' },
  { to: '/stock', labelKey: 'nav.stock' },
  { to: '/closing', labelKey: 'nav.closing' },
];

export type Tab = {
  to: string;
  labelKey: MessageKey;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  isActive: (pathname: string) => boolean;
};

const startsWithPath = (pathname: string, base: string) =>
  pathname === base || pathname.startsWith(`${base}/`);

export const TABS: readonly Tab[] = [
  { to: '/', labelKey: 'nav.home', icon: HomeIcon, isActive: (p) => p === '/' },
  {
    to: '/customers',
    labelKey: 'nav.customers',
    icon: CustomersIcon,
    isActive: (p) => startsWithPath(p, '/customers'),
  },
  {
    to: '/bills',
    labelKey: 'nav.bills',
    icon: BillsIcon,
    isActive: (p) => startsWithPath(p, '/bills'),
  },
  {
    to: '/more',
    labelKey: 'nav.more',
    icon: MoreIcon,
    isActive: (p) =>
      startsWithPath(p, '/more') || MODULE_LINKS.some((link) => startsWithPath(p, link.to)),
  },
];
