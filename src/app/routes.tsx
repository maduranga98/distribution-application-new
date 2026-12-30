import { Suspense, lazy } from 'react';
import { Outlet, createBrowserRouter, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './ErrorBoundary';
import { RouteError } from './RouteError';
import { StatusScreen } from './StatusScreen';
import { t } from '../lib/i18n';
import { DASHBOARD_ROLES } from '../lib/permissions';
import { Layout } from './Layout';
import { NotFoundPage } from './NotFoundPage';
import { GuestOnly, RequireAuth } from './RequireAuth';
import { RequirePlatformAdmin } from './RequirePlatformAdmin';
import { RequireRole } from './RequireRole';

// Every screen is its own chunk: the first page a visitor opens downloads only
// the shell and that screen, never the whole app.
const ForgotPasswordPage = lazy(() =>
  import('../features/auth/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })),
);
const LoginPage = lazy(() =>
  import('../features/auth/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const RepAppPage = lazy(() =>
  import('../features/auth/RepAppPage').then((m) => ({ default: m.RepAppPage })),
);
const MaterialsPage = lazy(() =>
  import('../features/materials/MaterialsPage').then((m) => ({ default: m.MaterialsPage })),
);
const PurchasingPage = lazy(() =>
  import('../features/purchasing/PurchasingPage').then((m) => ({ default: m.PurchasingPage })),
);
const PurchaseOrderFormPage = lazy(() =>
  import('../features/purchasing/OrderFormPage').then((m) => ({
    default: m.PurchaseOrderFormPage,
  })),
);
const PurchaseOrderPage = lazy(() =>
  import('../features/purchasing/OrderDetailPage').then((m) => ({
    default: m.PurchaseOrderPage,
  })),
);
const ProductionPage = lazy(() =>
  import('../features/production/ProductionPage').then((m) => ({ default: m.ProductionPage })),
);
const AccountsPage = lazy(() =>
  import('../features/accounts/AccountsPage').then((m) => ({ default: m.AccountsPage })),
);
const AddStockPage = lazy(() =>
  import('../features/stock/AddStockPage').then((m) => ({ default: m.AddStockPage })),
);
const CostingPage = lazy(() =>
  import('../features/costing/CostingPage').then((m) => ({ default: m.CostingPage })),
);
const BalancesPage = lazy(() =>
  import('../features/finance/BalancesPage').then((m) => ({ default: m.BalancesPage })),
);
const BillDetailPage = lazy(() =>
  import('../features/bills/BillDetailPage').then((m) => ({ default: m.BillDetailPage })),
);
const BillsPage = lazy(() =>
  import('../features/bills/BillsPage').then((m) => ({ default: m.BillsPage })),
);
const ManualBillPage = lazy(() =>
  import('../features/bills/ManualBillPage').then((m) => ({ default: m.ManualBillPage })),
);
const CustomerDetailPage = lazy(() =>
  import('../features/customers/CustomerDetailPage').then((m) => ({
    default: m.CustomerDetailPage,
  })),
);
const CustomerImportPage = lazy(() =>
  import('../features/customers/CustomerImportPage').then((m) => ({
    default: m.CustomerImportPage,
  })),
);
const CustomersPage = lazy(() =>
  import('../features/customers/CustomersPage').then((m) => ({ default: m.CustomersPage })),
);
const DistributorDetailPage = lazy(() =>
  import('../features/distributors/DistributorDetailPage').then((m) => ({
    default: m.DistributorDetailPage,
  })),
);
const DistributorImportPage = lazy(() =>
  import('../features/distributors/DistributorImportPage').then((m) => ({
    default: m.DistributorImportPage,
  })),
);
const MyBusinessPage = lazy(() =>
  import('../features/distributors/MyBusinessPage').then((m) => ({ default: m.MyBusinessPage })),
);
const DistributorsPage = lazy(() =>
  import('../features/distributors/DistributorsPage').then((m) => ({
    default: m.DistributorsPage,
  })),
);
const GrnDetailPage = lazy(() =>
  import('../features/grn/GrnDetailPage').then((m) => ({ default: m.GrnDetailPage })),
);
const GrnFormPage = lazy(() =>
  import('../features/grn/GrnFormPage').then((m) => ({ default: m.GrnFormPage })),
);
const GrnPage = lazy(() => import('../features/grn/GrnPage').then((m) => ({ default: m.GrnPage })));
const LoadingPage = lazy(() =>
  import('../features/loading/LoadingPage').then((m) => ({ default: m.LoadingPage })),
);
const LoadingFormPage = lazy(() =>
  import('../features/loading/LoadingFormPage').then((m) => ({ default: m.LoadingFormPage })),
);
const LoadingDetailPage = lazy(() =>
  import('../features/loading/LoadingDetailPage').then((m) => ({ default: m.LoadingDetailPage })),
);
const ReceiveGrnPage = lazy(() =>
  import('../features/grn/ReceiveGrnPage').then((m) => ({ default: m.ReceiveGrnPage })),
);
const OrderDetailPage = lazy(() =>
  import('../features/orders/OrderDetailPage').then((m) => ({ default: m.OrderDetailPage })),
);
const OrderFormPage = lazy(() =>
  import('../features/orders/OrderFormPage').then((m) => ({ default: m.OrderFormPage })),
);
const OrdersPage = lazy(() =>
  import('../features/orders/OrdersPage').then((m) => ({ default: m.OrdersPage })),
);
const PickListPage = lazy(() =>
  import('../features/orders/PickListPage').then((m) => ({ default: m.PickListPage })),
);
const OverviewPage = lazy(() =>
  import('../features/overview/OverviewPage').then((m) => ({ default: m.OverviewPage })),
);
const DepositSlipPage = lazy(() =>
  import('../features/finance/DepositSlipPage').then((m) => ({ default: m.DepositSlipPage })),
);
const ChequesPage = lazy(() =>
  import('../features/finance/ChequesPage').then((m) => ({ default: m.ChequesPage })),
);
const PaymentDetailPage = lazy(() =>
  import('../features/finance/PaymentDetailPage').then((m) => ({ default: m.PaymentDetailPage })),
);
const PaymentsPage = lazy(() =>
  import('../features/finance/PaymentsPage').then((m) => ({ default: m.PaymentsPage })),
);
const RecordPaymentPage = lazy(() =>
  import('../features/finance/RecordPaymentPage').then((m) => ({ default: m.RecordPaymentPage })),
);
const StatementPage = lazy(() =>
  import('../features/finance/StatementPage').then((m) => ({ default: m.StatementPage })),
);
const PriceListDetailPage = lazy(() =>
  import('../features/products/PriceListDetailPage').then((m) => ({
    default: m.PriceListDetailPage,
  })),
);
const PriceListsPage = lazy(() =>
  import('../features/products/PriceListsPage').then((m) => ({ default: m.PriceListsPage })),
);
const ProductDetailPage = lazy(() =>
  import('../features/products/ProductDetailPage').then((m) => ({ default: m.ProductDetailPage })),
);
const ProductImportPage = lazy(() =>
  import('../features/products/ProductImportPage').then((m) => ({ default: m.ProductImportPage })),
);
const ProductsPage = lazy(() =>
  import('../features/products/ProductsPage').then((m) => ({ default: m.ProductsPage })),
);
const SmsLogPage = lazy(() =>
  import('../features/sms/SmsLogPage').then((m) => ({ default: m.SmsLogPage })),
);
const SettingsPage = lazy(() =>
  import('../features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const MovementsPage = lazy(() =>
  import('../features/stock/MovementsPage').then((m) => ({ default: m.MovementsPage })),
);
const OpeningImportPage = lazy(() =>
  import('../features/stock/OpeningImportPage').then((m) => ({ default: m.OpeningImportPage })),
);
const StocktakePage = lazy(() =>
  import('../features/stock/StocktakePage').then((m) => ({ default: m.StocktakePage })),
);
const StockPage = lazy(() =>
  import('../features/stock/StockPage').then((m) => ({ default: m.StockPage })),
);
const StoresPage = lazy(() =>
  import('../features/stores/StoresPage').then((m) => ({ default: m.StoresPage })),
);
const TeamPage = lazy(() =>
  import('../features/team/TeamPage').then((m) => ({ default: m.TeamPage })),
);
const RoutesPage = lazy(() =>
  import('../features/routes/RoutesPage').then((m) => ({ default: m.RoutesPage })),
);
const ReportsPage = lazy(() =>
  import('../features/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })),
);
const ClosingsPage = lazy(() =>
  import('../features/closings/ClosingsPage').then((m) => ({ default: m.ClosingsPage })),
);
const ClosingDetailPage = lazy(() =>
  import('../features/closings/ClosingDetailPage').then((m) => ({
    default: m.ClosingDetailPage,
  })),
);
const MarketReturnsPage = lazy(() =>
  import('../features/marketReturns/MarketReturnsPage').then((m) => ({
    default: m.MarketReturnsPage,
  })),
);
const MarketReturnDetailPage = lazy(() =>
  import('../features/marketReturns/MarketReturnDetailPage').then((m) => ({
    default: m.MarketReturnDetailPage,
  })),
);
const ClaimDetailPage = lazy(() =>
  import('../features/marketReturns/ClaimDetailPage').then((m) => ({
    default: m.ClaimDetailPage,
  })),
);
const CashbookPage = lazy(() =>
  import('../features/cashbook/CashbookPage').then((m) => ({ default: m.CashbookPage })),
);
const RepsPage = lazy(() =>
  import('../features/team/RepsPage').then((m) => ({ default: m.RepsPage })),
);
const CompanyTeamPage = lazy(() =>
  import('../features/team/CompanyTeamPage').then((m) => ({ default: m.CompanyTeamPage })),
);
const TargetsPage = lazy(() =>
  import('../features/targets/TargetsPage').then((m) => ({ default: m.TargetsPage })),
);
const MyTargetsPage = lazy(() =>
  import('../features/targets/MyTargetsPage').then((m) => ({ default: m.MyTargetsPage })),
);
const RepPage = lazy(() =>
  import('../features/team/RepPage').then((m) => ({ default: m.RepPage })),
);
const ReportRoute = lazy(() =>
  import('../features/reports/ReportsPage').then((m) => ({ default: m.ReportRoute })),
);

/** The outermost route: a render-error boundary that resets on navigation, and a loading fallback. */
function AppRoot() {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary resetKey={pathname}>
      <Suspense fallback={<StatusScreen loading={t('route.loading')} />}>
        <Outlet />
      </Suspense>
    </ErrorBoundary>
  );
}

export const router = createBrowserRouter([
  {
    element: <AppRoot />,
    errorElement: <RouteError />,
    children: [
      {
        element: <GuestOnly />,
        children: [
          { path: 'login', element: <LoginPage /> },
          { path: 'forgot-password', element: <ForgotPasswordPage /> },
        ],
      },
      {
        // The product owner's console. Code-split: company users never download it.
        element: <RequirePlatformAdmin />,
        children: [
          {
            path: 'platform',
            lazy: async () => ({
              Component: (await import('../features/platform/PlatformLayout')).PlatformLayout,
            }),
            children: [
              {
                index: true,
                lazy: async () => ({
                  Component: (await import('../features/platform/CompaniesPage')).CompaniesPage,
                }),
              },
              {
                path: 'companies/new',
                lazy: async () => ({
                  Component: (await import('../features/platform/CreateCompanyPage'))
                    .CreateCompanyPage,
                }),
              },
              {
                path: 'companies/:companyId',
                lazy: async () => ({
                  Component: (await import('../features/platform/CompanyDetailPage'))
                    .CompanyDetailPage,
                }),
              },
              {
                path: 'demo',
                lazy: async () => ({
                  Component: (await import('../features/platform/PlatformPage')).PlatformPage,
                }),
              },
              {
                path: 'users',
                lazy: async () => ({
                  Component: (await import('../features/platform/PlatformUsersPage'))
                    .PlatformUsersPage,
                }),
              },
              {
                path: 'support/:companyId',
                lazy: async () => ({
                  Component: (await import('../features/platform/SupportPage')).SupportPage,
                }),
              },
              { path: '*', element: <NotFoundPage /> },
            ],
          },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <RequireRole roles={['rep']} redirectTo="/" />,
            children: [{ path: 'rep-app', element: <RepAppPage /> }],
          },
          {
            element: <RequireRole roles={DASHBOARD_ROLES} />,
            children: [
              {
                element: <Layout />,
                children: [
                  { index: true, element: <OverviewPage /> },
                  { path: 'orders', element: <OrdersPage /> },
                  { path: 'orders/new', element: <OrderFormPage /> },
                  { path: 'orders/:id', element: <OrderDetailPage /> },
                  { path: 'orders/:id/pick', element: <PickListPage /> },
                  { path: 'grn', element: <GrnPage /> },
                  { path: 'grn/new', element: <GrnFormPage /> },
                  { path: 'grn/:id', element: <GrnDetailPage /> },
                  { path: 'grn/:id/edit', element: <GrnFormPage /> },
                  { path: 'grn/:id/receive', element: <ReceiveGrnPage /> },
                  { path: 'loading', element: <LoadingPage /> },
                  {
                    // Only a distributor writes loading drafts; the rules refuse everyone else.
                    element: <RequireRole roles={['distributor']} redirectTo="/loading" />,
                    children: [
                      { path: 'loading/new', element: <LoadingFormPage /> },
                      { path: 'loading/:id/edit', element: <LoadingFormPage /> },
                    ],
                  },
                  { path: 'loading/:id', element: <LoadingDetailPage /> },
                  { path: 'closings', element: <ClosingsPage /> },
                  { path: 'closings/:id', element: <ClosingDetailPage /> },
                  { path: 'market-returns', element: <MarketReturnsPage /> },
                  { path: 'market-returns/claims/:id', element: <ClaimDetailPage /> },
                  { path: 'market-returns/:id', element: <MarketReturnDetailPage /> },
                  { path: 'cashbook', element: <CashbookPage /> },
                  { path: 'bills', element: <BillsPage /> },
                  {
                    element: <RequireRole roles={['owner', 'manager']} redirectTo="/bills" />,
                    children: [{ path: 'bills/new', element: <ManualBillPage /> }],
                  },
                  { path: 'bills/:id', element: <BillDetailPage /> },
                  { path: 'distributors', element: <DistributorsPage /> },
                  { path: 'distributors/import', element: <DistributorImportPage /> },
                  { path: 'distributors/:id', element: <DistributorDetailPage /> },
                  {
                    element: <RequireRole roles={['distributor']} redirectTo="/" />,
                    children: [{ path: 'my-business', element: <MyBusinessPage /> }],
                  },
                  { path: 'products', element: <ProductsPage /> },
                  { path: 'products/import', element: <ProductImportPage /> },
                  { path: 'products/price-lists', element: <PriceListsPage /> },
                  { path: 'products/price-lists/:id', element: <PriceListDetailPage /> },
                  { path: 'products/:id', element: <ProductDetailPage /> },
                  {
                    element: <RequireRole roles={['owner', 'manager']} redirectTo="/products" />,
                    children: [{ path: 'costing', element: <CostingPage /> }],
                  },
                  { path: 'stores', element: <StoresPage /> },
                  { path: 'stock', element: <StockPage /> },
                  { path: 'stock/movements', element: <MovementsPage /> },
                  {
                    element: <RequireRole roles={['owner', 'manager', 'store']} redirectTo="/" />,
                    children: [
                      { path: 'materials', element: <MaterialsPage /> },
                      { path: 'production', element: <ProductionPage /> },
                    ],
                  },
                  {
                    element: <RequireRole roles={['owner', 'manager', 'store']} redirectTo="/" />,
                    children: [
                      { path: 'purchasing', element: <PurchasingPage /> },
                      { path: 'purchasing/orders/:id', element: <PurchaseOrderPage /> },
                    ],
                  },
                  {
                    element: <RequireRole roles={['owner', 'manager']} redirectTo="/purchasing" />,
                    children: [
                      { path: 'purchasing/orders/new', element: <PurchaseOrderFormPage /> },
                      { path: 'purchasing/orders/:id/edit', element: <PurchaseOrderFormPage /> },
                    ],
                  },
                  {
                    element: (
                      <RequireRole
                        roles={['owner', 'manager', 'distributor']}
                        redirectTo="/stock"
                      />
                    ),
                    children: [{ path: 'stock/stocktake/:id', element: <StocktakePage /> }],
                  },
                  {
                    element: (
                      <RequireRole roles={['owner', 'manager', 'store']} redirectTo="/stock" />
                    ),
                    children: [
                      { path: 'stock/add', element: <AddStockPage /> },
                      { path: 'stock/opening-import', element: <OpeningImportPage /> },
                    ],
                  },
                  { path: 'customers', element: <CustomersPage /> },
                  { path: 'customers/import', element: <CustomerImportPage /> },
                  { path: 'customers/:id', element: <CustomerDetailPage /> },
                  { path: 'team', element: <TeamPage /> },
                  { path: 'team/reps/:id', element: <RepPage /> },
                  {
                    element: <RequireRole roles={['distributor']} redirectTo="/team" />,
                    children: [{ path: 'team/targets', element: <MyTargetsPage /> }],
                  },
                  { path: 'reps', element: <RepsPage /> },
                  { path: 'routes', element: <RoutesPage /> },
                  { path: 'company-team', element: <CompanyTeamPage /> },
                  { path: 'fleet', element: <TeamPage fleet /> },
                  {
                    element: <RequireRole roles={['owner', 'manager']} redirectTo="/" />,
                    children: [
                      { path: 'accounts', element: <AccountsPage /> },
                      { path: 'targets', element: <TargetsPage /> },
                    ],
                  },
                  { path: 'payments', element: <PaymentsPage /> },
                  { path: 'payments/new', element: <RecordPaymentPage /> },
                  { path: 'payments/cheques', element: <ChequesPage /> },
                  { path: 'payments/cheques/deposits/:id', element: <DepositSlipPage /> },
                  { path: 'payments/:id', element: <PaymentDetailPage /> },
                  { path: 'balances', element: <BalancesPage /> },
                  { path: 'balances/statement/:type/:id', element: <StatementPage /> },
                  { path: 'reports', element: <ReportsPage /> },
                  { path: 'reports/:reportId', element: <ReportRoute /> },
                  { path: 'sms', element: <SmsLogPage /> },
                  { path: 'settings', element: <SettingsPage /> },
                  { path: '*', element: <NotFoundPage /> },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
]);
