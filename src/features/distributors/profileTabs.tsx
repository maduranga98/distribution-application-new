import type { ComponentType } from 'react';
import type { CompanyMode } from '../../lib/access';
import type { Distributor } from '../../lib/distributors';
import type { MessageKey } from '../../lib/i18n';
import type { ProfileAudience, ProfileTabRule } from '../../lib/profileTabs';
import { ChequesPage } from '../finance/ChequesPage';
import { BillsTab, CustomersTab, OrdersTab, PaymentsTab } from './ActivityTabs';
import { CreditTab } from './CreditTab';
import { CashbookTab } from '../cashbook/CashbookTab';
import { MarketReturnsTab } from '../marketReturns/MarketReturnsTab';
import { LoadingsTab } from './LoadingsTab';
import { OverviewTab } from './OverviewTab';
import { UsersProfileTab } from './UsersProfileTab';

/**
 * What every tab gets. Most tabs need only `distributorId`; `audience` and the
 * already loaded `distributor` are there for the few that differ between staff
 * and the distributor itself, so no tab loads or copies the profile again.
 */
export type ProfileTabProps = {
  distributorId: string;
  audience: ProfileAudience;
  distributor: Distributor;
};

export type ProfileTab = ProfileTabRule & {
  /** The ?tab= search param value. */
  value: string;
  labelKey: MessageKey;
  Component: ComponentType<ProfileTabProps>;
};

const BOTH: readonly ProfileAudience[] = ['staff', 'self'];
const ALL_MODES: readonly CompanyMode[] = ['principal', 'direct'];
// In direct mode (one distributor, 'self') there are no orders or company bills.
const PRINCIPAL_ONLY: readonly CompanyMode[] = ['principal'];

function define(tab: ProfileTab): ProfileTab {
  return tab;
}

/**
 * The tabs of the distributor profile, in display order. A later module adds
 * one entry here (and its label key) and both the staff view at
 * /distributors/:id and the distributor's own My business page show it, for the
 * audiences, modes and role action named on the entry. Nothing else changes.
 */
export const PROFILE_TABS: readonly ProfileTab[] = [
  define({
    value: 'overview',
    labelKey: 'distributors.tab.overview',
    audiences: BOTH,
    modes: ALL_MODES,
    action: null,
    Component: OverviewTab,
  }),
  define({
    value: 'orders',
    labelKey: 'distributors.tab.orders',
    audiences: BOTH,
    modes: PRINCIPAL_ONLY,
    action: 'order.read',
    Component: OrdersTab,
  }),
  define({
    value: 'bills',
    labelKey: 'distributors.tab.bills',
    audiences: BOTH,
    modes: PRINCIPAL_ONLY,
    action: 'bill.read',
    Component: BillsTab,
  }),
  define({
    value: 'payments',
    labelKey: 'distributors.tab.payments',
    audiences: BOTH,
    modes: ALL_MODES,
    action: 'payment.read',
    Component: PaymentsTab,
  }),
  define({
    // The company sees a distributor's shops only when the company setting allows it.
    value: 'customers',
    labelKey: 'distributors.tab.customers',
    audiences: BOTH,
    modes: ALL_MODES,
    action: 'customer.read',
    staffNeedsShopData: true,
    Component: CustomersTab,
  }),
  define({
    value: 'loadings',
    labelKey: 'distributors.tab.loadings',
    audiences: BOTH,
    modes: ALL_MODES,
    action: 'loading.read',
    Component: LoadingsTab,
  }),
  define({
    value: 'credit',
    labelKey: 'distributors.tab.credit',
    audiences: BOTH,
    modes: ALL_MODES,
    action: 'report.read',
    Component: CreditTab,
  }),
  define({
    value: 'cheques',
    labelKey: 'distributors.tab.cheques',
    audiences: BOTH,
    modes: ALL_MODES,
    action: 'payment.read',
    Component: ChequesPage,
  }),
  define({
    value: 'returns',
    labelKey: 'distributors.tab.returns',
    audiences: BOTH,
    modes: ALL_MODES,
    action: 'marketReturn.read',
    Component: MarketReturnsTab,
  }),
  define({
    value: 'cashbook',
    labelKey: 'distributors.tab.cashbook',
    audiences: BOTH,
    modes: ALL_MODES,
    action: 'cashbook.read',
    Component: CashbookTab,
  }),
  define({
    value: 'users',
    labelKey: 'distributors.tab.users',
    audiences: BOTH,
    modes: ALL_MODES,
    action: 'user.read',
    Component: UsersProfileTab,
  }),
];
