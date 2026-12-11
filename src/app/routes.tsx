import { createBrowserRouter } from 'react-router-dom';
import { BalancesPage } from '../features/balances/BalancesPage';
import { BillsPage } from '../features/bills/BillsPage';
import { CustomersPage } from '../features/customers/CustomersPage';
import { DistributorsPage } from '../features/distributors/DistributorsPage';
import { GrnPage } from '../features/grn/GrnPage';
import { OrdersPage } from '../features/orders/OrdersPage';
import { OverviewPage } from '../features/overview/OverviewPage';
import { PaymentsPage } from '../features/payments/PaymentsPage';
import { ProductsPage } from '../features/products/ProductsPage';
import { RepsPage } from '../features/reps/RepsPage';
import { ReportsPage } from '../features/reports/ReportsPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { StoresPage } from '../features/stores/StoresPage';
import { Layout } from './Layout';
import { NotFoundPage } from './NotFoundPage';

export const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { index: true, element: <OverviewPage /> },
      { path: 'orders', element: <OrdersPage /> },
      { path: 'grn', element: <GrnPage /> },
      { path: 'bills', element: <BillsPage /> },
      { path: 'distributors', element: <DistributorsPage /> },
      { path: 'products', element: <ProductsPage /> },
      { path: 'stores', element: <StoresPage /> },
      { path: 'customers', element: <CustomersPage /> },
      { path: 'reps', element: <RepsPage /> },
      { path: 'payments', element: <PaymentsPage /> },
      { path: 'balances', element: <BalancesPage /> },
      { path: 'reports', element: <ReportsPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
