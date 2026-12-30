import type { ComponentType } from 'react';
import type { Area } from '../lib/accessAreas';
import { canAccess, type Access, type CompanyMode, type Role } from '../lib/access';
import { customerAccess } from '../lib/customerAccess';
import type { MessageKey } from '../lib/i18n';
import {
  AccountsIcon,
  BalancesIcon,
  BillsIcon,
  CashbookIcon,
  ClosingsIcon,
  CustomersIcon,
  DistributorsIcon,
  GrnIcon,
  LoadingIcon,
  MarketReturnsIcon,
  MaterialsIcon,
  MessageIcon,
  OrdersIcon,
  OverviewIcon,
  PaymentsIcon,
  ProductionIcon,
  ProductsIcon,
  RepsIcon,
  RoutesIcon,
  ReportsIcon,
  SettingsIcon,
  StockIcon,
  StoresIcon,
  TargetsIcon,
  type IconProps,
} from '../ui/icons';

/** Company settings that decide whether a nav item is shown. */
export type NavFlags = {
  companySeesShopData: boolean;
  /** Areas the user's access profile has switched off. */
  off?: readonly Area[];
};

export type NavItem = Access & {
  to: string;
  titleKey: MessageKey;
  icon: ComponentType<IconProps>;
  /** Hidden when the user's access profile switches this area off. */
  area?: Area;
  /** Only for users no access profile restricts. */
  unrestrictedOnly?: boolean;
  /** Shown in the menu to these roles only; other allowed roles may still open the route. */
  menuRoles?: readonly Role[];
  /** A further test on top of roles and modes, for items that depend on company settings. */
  visible?: (role: Role, mode: CompanyMode, flags: NavFlags) => boolean;
};

export type NavGroup = {
  /** Groups without a label are rendered as a single stand-alone item. */
  labelKey?: MessageKey;
  items: readonly NavItem[];
};

const ALL_MODES = ['principal', 'direct'] as const;
// Principal-only: in direct mode (a single distributor) orders, company bills and
// the distributors list do not exist.
const PRINCIPAL_ONLY = ['principal'] as const;

const COMPANY_STAFF = ['owner', 'manager'] as const;
// The distributor operations screens: staff oversee, the distributor works in them.
const STAFF_AND_DISTRIBUTOR = [...COMPANY_STAFF, 'distributor'] as const;

/** The single source of truth for navigation, page titles and route access. */
export const NAV_GROUPS: readonly NavGroup[] = [
  {
    items: [
      {
        to: '/',
        titleKey: 'nav.overview',
        icon: OverviewIcon,
        roles: ['owner', 'manager', 'store', 'distributor'],
        modes: ALL_MODES,
      },
    ],
  },
  {
    labelKey: 'nav.group.operations',
    items: [
      {
        to: '/orders',
        area: 'orders',
        titleKey: 'nav.orders',
        icon: OrdersIcon,
        roles: ['owner', 'manager', 'store', 'distributor'],
        modes: PRINCIPAL_ONLY,
      },
      {
        to: '/grn',
        area: 'orders',
        titleKey: 'nav.grn',
        icon: GrnIcon,
        roles: ['owner', 'manager', 'store', 'distributor'],
        modes: ALL_MODES,
      },
      {
        to: '/stock',
        area: 'stock',
        titleKey: 'nav.stock',
        icon: StockIcon,
        roles: [...COMPANY_STAFF, 'store', 'distributor'],
        modes: ALL_MODES,
      },
      {
        // The company's own raw materials; never a distributor's.
        to: '/materials',
        titleKey: 'nav.materials',
        icon: MaterialsIcon,
        roles: [...COMPANY_STAFF, 'store'],
        modes: ALL_MODES,
        area: 'stock',
      },
      {
        to: '/production',
        titleKey: 'nav.production',
        icon: ProductionIcon,
        roles: [...COMPANY_STAFF, 'store'],
        modes: ALL_MODES,
        area: 'stock',
      },
      {
        // Buying into company stock; what is owed is paid from Accounts.
        to: '/purchasing',
        area: 'stock',
        titleKey: 'nav.purchasing',
        icon: GrnIcon,
        roles: [...COMPANY_STAFF, 'store'],
        modes: PRINCIPAL_ONLY,
      },
      {
        to: '/loading',
        area: 'reps',
        titleKey: 'nav.loading',
        icon: LoadingIcon,
        roles: STAFF_AND_DISTRIBUTOR,
        modes: ALL_MODES,
      },
      {
        to: '/routes',
        area: 'reps',
        titleKey: 'nav.routes',
        icon: RoutesIcon,
        roles: STAFF_AND_DISTRIBUTOR,
        modes: ALL_MODES,
      },
      {
        to: '/closings',
        area: 'reps',
        titleKey: 'nav.closings',
        icon: ClosingsIcon,
        roles: STAFF_AND_DISTRIBUTOR,
        modes: ALL_MODES,
      },
      {
        to: '/market-returns',
        area: 'stock',
        titleKey: 'nav.marketReturns',
        icon: MarketReturnsIcon,
        roles: STAFF_AND_DISTRIBUTOR,
        modes: ALL_MODES,
      },
      {
        to: '/bills',
        area: 'orders',
        titleKey: 'nav.bills',
        icon: BillsIcon,
        roles: [...COMPANY_STAFF, 'distributor'],
        modes: PRINCIPAL_ONLY,
      },
      {
        to: '/sms',
        area: 'settings',
        titleKey: 'nav.sms',
        icon: MessageIcon,
        roles: COMPANY_STAFF,
        modes: ALL_MODES,
      },
    ],
  },
  {
    labelKey: 'nav.group.people',
    items: [
      {
        to: '/distributors',
        area: 'distributors',
        titleKey: 'nav.distributors',
        icon: DistributorsIcon,
        roles: COMPANY_STAFF,
        modes: PRINCIPAL_ONLY,
      },
      {
        to: '/reps',
        area: 'reps',
        titleKey: 'nav.salesReps',
        icon: RepsIcon,
        roles: COMPANY_STAFF,
        modes: ALL_MODES,
      },
      {
        to: '/targets',
        area: 'reps',
        titleKey: 'nav.targets',
        icon: TargetsIcon,
        roles: COMPANY_STAFF,
        modes: ALL_MODES,
      },
      {
        to: '/company-team',
        titleKey: 'nav.companyTeam',
        icon: CustomersIcon,
        unrestrictedOnly: true,
        roles: COMPANY_STAFF,
        modes: ALL_MODES,
      },
      {
        to: '/fleet',
        area: 'reps',
        titleKey: 'nav.fleet',
        icon: LoadingIcon,
        roles: COMPANY_STAFF,
        modes: ALL_MODES,
      },
    ],
  },
  {
    labelKey: 'nav.group.masterData',
    items: [
      {
        // The distributor's own profile. In direct mode the profile is the company
        // settings page, so the item is hidden.
        to: '/my-business',
        titleKey: 'nav.myBusiness',
        icon: DistributorsIcon,
        roles: ['distributor'],
        modes: PRINCIPAL_ONLY,
      },
      {
        to: '/products',
        area: 'products',
        titleKey: 'nav.products',
        icon: ProductsIcon,
        roles: [...COMPANY_STAFF, 'store'],
        modes: ALL_MODES,
      },
      {
        // What products cost the company to make. Never shown to distributors or reps.
        to: '/costing',
        area: 'products',
        titleKey: 'nav.costing',
        icon: ProductsIcon,
        roles: COMPANY_STAFF,
        modes: ALL_MODES,
      },
      {
        to: '/stores',
        area: 'products',
        titleKey: 'nav.stores',
        icon: StoresIcon,
        roles: [...COMPANY_STAFF, 'store'],
        modes: ALL_MODES,
      },
      {
        to: '/customers',
        area: 'distributors',
        titleKey: 'nav.customers',
        icon: CustomersIcon,
        roles: [...COMPANY_STAFF, 'distributor'],
        modes: ALL_MODES,
        // Distributors own their shops; the company sees them only when settings allow.
        visible: (role, mode, flags) =>
          customerAccess(role, mode, flags.companySeesShopData).module,
      },
      {
        to: '/team',
        titleKey: 'nav.team',
        icon: RepsIcon,
        // Staff use Sales reps, Company team and Vehicles; /team still opens rep pages for them.
        menuRoles: ['distributor'],
        roles: [...COMPANY_STAFF, 'distributor'],
        modes: ALL_MODES,
      },
    ],
  },
  {
    labelKey: 'nav.group.finance',
    items: [
      {
        // The company's own books. In direct mode the company is the distributor and uses the cash book.
        to: '/accounts',
        area: 'finance',
        titleKey: 'nav.accounts',
        icon: AccountsIcon,
        roles: COMPANY_STAFF,
        modes: PRINCIPAL_ONLY,
      },
      {
        to: '/payments',
        area: 'finance',
        titleKey: 'nav.payments',
        icon: PaymentsIcon,
        roles: [...COMPANY_STAFF, 'distributor'],
        modes: ALL_MODES,
      },
      {
        to: '/balances',
        area: 'finance',
        titleKey: 'nav.balances',
        icon: BalancesIcon,
        roles: [...COMPANY_STAFF, 'distributor'],
        modes: ALL_MODES,
      },
      {
        to: '/cashbook',
        area: 'finance',
        titleKey: 'nav.cashbook',
        icon: CashbookIcon,
        roles: STAFF_AND_DISTRIBUTOR,
        modes: ALL_MODES,
      },
    ],
  },
  {
    items: [
      {
        to: '/reports',
        titleKey: 'nav.reports',
        icon: ReportsIcon,
        roles: [...COMPANY_STAFF, 'store', 'distributor'],
        modes: ALL_MODES,
      },
    ],
  },
  {
    items: [
      {
        to: '/settings',
        area: 'settings',
        titleKey: 'nav.settings',
        icon: SettingsIcon,
        roles: COMPANY_STAFF,
        modes: ALL_MODES,
      },
    ],
  },
];

/** Whether an item is available to this role in this company mode and settings. */
export function isNavItemVisible(
  item: NavItem,
  role: Role,
  mode: CompanyMode,
  flags: NavFlags,
): boolean {
  const off = flags.off ?? [];
  if (item.area && off.includes(item.area)) return false;
  if (item.unrestrictedOnly && off.length > 0) return false;
  return canAccess(item, role, mode) && (item.visible?.(role, mode, flags) ?? true);
}

/** Groups with only the items this role may see in this company mode. */
export function visibleGroups(role: Role, mode: CompanyMode, flags: NavFlags): NavGroup[] {
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) =>
        (item.menuRoles?.includes(role) ?? true) && isNavItemVisible(item, role, mode, flags),
    ),
  })).filter((group) => group.items.length > 0);
}

/** The nav item whose page contains `pathname`, if any. */
export function findNavItem(pathname: string): NavItem | undefined {
  for (const group of NAV_GROUPS) {
    for (const item of group.items) {
      if (
        item.to === '/'
          ? pathname === '/'
          : pathname === item.to || pathname.startsWith(`${item.to}/`)
      ) {
        return item;
      }
    }
  }
  return undefined;
}
