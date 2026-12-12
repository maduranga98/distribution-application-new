import { Navigate, createBrowserRouter } from 'react-router-dom';
import { ForgotPasswordPage } from '../features/auth/ForgotPasswordPage';
import { LoginPage } from '../features/auth/LoginPage';
import { RepAppPage } from '../features/auth/RepAppPage';
import { BalancesPage } from '../features/finance/BalancesPage';
import { BillDetailPage } from '../features/bills/BillDetailPage';
import { BillsPage } from '../features/bills/BillsPage';
import { ManualBillPage } from '../features/bills/ManualBillPage';
import { CustomerDetailPage } from '../features/customers/CustomerDetailPage';
import { CustomerImportPage } from '../features/customers/CustomerImportPage';
import { CustomersPage } from '../features/customers/CustomersPage';
import { DistributorDetailPage } from '../features/distributors/DistributorDetailPage';
import { DistributorImportPage } from '../features/distributors/DistributorImportPage';
import { DistributorsPage } from '../features/distributors/DistributorsPage';
import { GrnDetailPage } from '../features/grn/GrnDetailPage';
import { GrnFormPage } from '../features/grn/GrnFormPage';
import { GrnPage } from '../features/grn/GrnPage';
import { ReceiveGrnPage } from '../features/grn/ReceiveGrnPage';
import { OrderDetailPage } from '../features/orders/OrderDetailPage';
import { OrderFormPage } from '../features/orders/OrderFormPage';
import { OrdersPage } from '../features/orders/OrdersPage';
import { PickListPage } from '../features/orders/PickListPage';
import { OverviewPage } from '../features/overview/OverviewPage';
import { ChequesPage } from '../features/finance/ChequesPage';
import { PaymentDetailPage } from '../features/finance/PaymentDetailPage';
import { PaymentsPage } from '../features/finance/PaymentsPage';
import { RecordPaymentPage } from '../features/finance/RecordPaymentPage';
import { StatementPage } from '../features/finance/StatementPage';
import { PriceListDetailPage } from '../features/products/PriceListDetailPage';
import { PriceListsPage } from '../features/products/PriceListsPage';
import { ProductDetailPage } from '../features/products/ProductDetailPage';
import { ProductImportPage } from '../features/products/ProductImportPage';
import { ProductsPage } from '../features/products/ProductsPage';
import { ReportRoute, ReportsPage } from '../features/reports/ReportsPage';
import { SmsLogPage } from '../features/sms/SmsLogPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { MovementsPage } from '../features/stock/MovementsPage';
import { OpeningImportPage } from '../features/stock/OpeningImportPage';
import { StockPage } from '../features/stock/StockPage';
import { StoresPage } from '../features/stores/StoresPage';
import { TeamPage } from '../features/team/TeamPage';
import { DASHBOARD_ROLES } from '../lib/permissions';
import { Layout } from './Layout';
import { NotFoundPage } from './NotFoundPage';
import { GuestOnly, RequireAuth } from './RequireAuth';
import { RequirePlatformAdmin } from './RequirePlatformAdmin';
import { RequireRole } from './RequireRole';

export const router = createBrowserRouter([
  {
    element: <GuestOnly />,
    children: [
      { path: 'login', element: <LoginPage /> },
      { path: 'forgot-password', element: <ForgotPasswordPage /> },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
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
              { path: 'bills', element: <BillsPage /> },
              {
                element: <RequireRole roles={['owner', 'manager']} redirectTo="/bills" />,
                children: [{ path: 'bills/new', element: <ManualBillPage /> }],
              },
              { path: 'bills/:id', element: <BillDetailPage /> },
              { path: 'distributors', element: <DistributorsPage /> },
              { path: 'distributors/import', element: <DistributorImportPage /> },
              { path: 'distributors/:id', element: <DistributorDetailPage /> },
              { path: 'products', element: <ProductsPage /> },
              { path: 'products/import', element: <ProductImportPage /> },
              { path: 'products/price-lists', element: <PriceListsPage /> },
              { path: 'products/price-lists/:id', element: <PriceListDetailPage /> },
              { path: 'products/:id', element: <ProductDetailPage /> },
              { path: 'stores', element: <StoresPage /> },
              { path: 'stock', element: <StockPage /> },
              { path: 'stock/movements', element: <MovementsPage /> },
              {
                element: <RequireRole roles={['owner', 'manager', 'store']} redirectTo="/stock" />,
                children: [{ path: 'stock/opening-import', element: <OpeningImportPage /> }],
              },
              { path: 'customers', element: <CustomersPage /> },
              { path: 'customers/import', element: <CustomerImportPage /> },
              { path: 'customers/:id', element: <CustomerDetailPage /> },
              { path: 'team', element: <TeamPage /> },
              { path: 'reps', element: <Navigate to="/team" replace /> },
              { path: 'payments', element: <PaymentsPage /> },
              { path: 'payments/new', element: <RecordPaymentPage /> },
              { path: 'payments/cheques', element: <ChequesPage /> },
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
]);
