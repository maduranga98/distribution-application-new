import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { canAccess, type Access, type CompanyMode, type Role } from '../../lib/access';
import type { MessageKey } from '../../lib/i18n';

export type ReportGroup = 'sales' | 'money' | 'stock' | 'operations';

export type ReportDefinition = Access & {
  id: string;
  group: ReportGroup;
  titleKey: MessageKey;
  descriptionKey: MessageKey;
  Component: LazyExoticComponent<ComponentType>;
};

const STAFF: readonly Role[] = ['owner', 'manager'];
const STAFF_AND_DISTRIBUTOR: readonly Role[] = ['owner', 'manager', 'distributor'];
const STOCK_ROLES: readonly Role[] = ['owner', 'manager', 'store', 'distributor'];
const ALL_MODES: readonly CompanyMode[] = ['principal', 'direct'];
const PRINCIPAL: readonly CompanyMode[] = ['principal'];

/**
 * Every report. Each page is its own chunk, loaded only when opened. Managers
 * and owners see all; the store role only stock; a distributor only its own
 * numbers (the data layer filters them, these lists only decide what is shown).
 */
export const REPORTS: readonly ReportDefinition[] = [
  {
    id: 'sales-by-distributor',
    group: 'sales',
    titleKey: 'reports.salesByDistributor.title',
    descriptionKey: 'reports.salesByDistributor.description',
    roles: STAFF,
    modes: PRINCIPAL,
    Component: lazy(() => import('./reports/SalesByDistributorReport')),
  },
  {
    id: 'monthly-sales',
    group: 'sales',
    titleKey: 'reports.monthlySales.title',
    descriptionKey: 'reports.monthlySales.description',
    roles: STAFF_AND_DISTRIBUTOR,
    modes: ALL_MODES,
    Component: lazy(() => import('./reports/MonthlySalesReport')),
  },
  {
    id: 'rep-performance',
    group: 'sales',
    titleKey: 'reports.repPerformance.title',
    descriptionKey: 'reports.repPerformance.description',
    roles: STAFF_AND_DISTRIBUTOR,
    modes: ALL_MODES,
    Component: lazy(() => import('./reports/RepPerformanceReport')),
  },
  {
    id: 'sales-by-product',
    group: 'sales',
    titleKey: 'reports.salesByProduct.title',
    descriptionKey: 'reports.salesByProduct.description',
    roles: STAFF_AND_DISTRIBUTOR,
    modes: ALL_MODES,
    Component: lazy(() => import('./reports/SalesByProductReport')),
  },
  {
    id: 'sales-by-rep',
    group: 'sales',
    titleKey: 'reports.salesByRep.title',
    descriptionKey: 'reports.salesByRep.description',
    roles: STAFF_AND_DISTRIBUTOR,
    modes: ALL_MODES,
    Component: lazy(() => import('./reports/SalesByRepReport')),
  },
  {
    id: 'sales-by-route',
    group: 'sales',
    titleKey: 'reports.salesByRoute.title',
    descriptionKey: 'reports.salesByRoute.description',
    roles: STAFF_AND_DISTRIBUTOR,
    modes: ALL_MODES,
    Component: lazy(() => import('./reports/SalesByRouteReport')),
  },
  {
    id: 'attendance',
    group: 'sales',
    titleKey: 'reports.attendance.title',
    descriptionKey: 'reports.attendance.description',
    roles: STAFF_AND_DISTRIBUTOR,
    modes: ALL_MODES,
    Component: lazy(() => import('./reports/AttendanceReport')),
  },
  {
    id: 'collections',
    group: 'money',
    titleKey: 'reports.collections.title',
    descriptionKey: 'reports.collections.description',
    roles: STAFF_AND_DISTRIBUTOR,
    modes: ALL_MODES,
    Component: lazy(() => import('./reports/CollectionsReport')),
  },
  {
    id: 'expenses',
    group: 'money',
    titleKey: 'reports.expenses.title',
    descriptionKey: 'reports.expenses.description',
    roles: STAFF_AND_DISTRIBUTOR,
    modes: ALL_MODES,
    Component: lazy(() => import('./reports/ExpensesReport')),
  },
  {
    id: 'cash-summary',
    group: 'money',
    titleKey: 'reports.cashSummary.title',
    descriptionKey: 'reports.cashSummary.description',
    roles: STAFF_AND_DISTRIBUTOR,
    modes: ALL_MODES,
    Component: lazy(() => import('./reports/CashSummaryReport')),
  },
  {
    id: 'outstanding-ageing',
    group: 'money',
    titleKey: 'reports.ageing.title',
    descriptionKey: 'reports.ageing.description',
    roles: STAFF_AND_DISTRIBUTOR,
    modes: ALL_MODES,
    Component: lazy(() => import('./reports/OutstandingAgeingReport')),
  },
  {
    id: 'stock-on-hand',
    group: 'stock',
    titleKey: 'reports.stockOnHand.title',
    descriptionKey: 'reports.stockOnHand.description',
    roles: STOCK_ROLES,
    modes: ALL_MODES,
    Component: lazy(() => import('./reports/StockOnHandReport')),
  },
  {
    id: 'stock-valuation',
    group: 'stock',
    titleKey: 'reports.stockValuation.title',
    descriptionKey: 'reports.stockValuation.description',
    roles: STAFF_AND_DISTRIBUTOR,
    modes: ALL_MODES,
    Component: lazy(() => import('./reports/StockValuationReport')),
  },
  {
    id: 'stock-movements',
    group: 'stock',
    titleKey: 'reports.stockMovements.title',
    descriptionKey: 'reports.stockMovements.description',
    roles: STAFF_AND_DISTRIBUTOR,
    modes: ALL_MODES,
    Component: lazy(() => import('./reports/StockMovementsReport')),
  },
  {
    id: 'grn-discrepancies',
    group: 'stock',
    titleKey: 'reports.grn.title',
    descriptionKey: 'reports.grn.description',
    roles: STAFF_AND_DISTRIBUTOR,
    modes: PRINCIPAL,
    Component: lazy(() => import('./reports/GrnDiscrepanciesReport')),
  },
  {
    id: 'order-fulfilment',
    group: 'operations',
    titleKey: 'reports.fulfilment.title',
    descriptionKey: 'reports.fulfilment.description',
    roles: STAFF_AND_DISTRIBUTOR,
    modes: PRINCIPAL,
    Component: lazy(() => import('./reports/OrderFulfilmentReport')),
  },
  {
    id: 'sms-summary',
    group: 'operations',
    titleKey: 'reports.sms.title',
    descriptionKey: 'reports.sms.description',
    roles: STAFF,
    modes: PRINCIPAL,
    Component: lazy(() => import('./reports/SmsSummaryReport')),
  },
];

export const GROUP_ORDER: readonly ReportGroup[] = ['sales', 'money', 'stock', 'operations'];

export function reportsFor(role: Role, mode: CompanyMode): ReportDefinition[] {
  return REPORTS.filter((report) => canAccess(report, role, mode));
}

export function findReport(id: string | undefined): ReportDefinition | null {
  return REPORTS.find((report) => report.id === id) ?? null;
}
