import { createBrowserRouter } from 'react-router-dom';
import { AttendanceScreen } from '../features/attendance/AttendanceScreen';
import { ClosingScreen } from '../features/closing/ClosingScreen';
import { CustomersScreen } from '../features/customers/CustomersScreen';
import { HomeScreen } from '../features/home/HomeScreen';
import { InvoicesScreen } from '../features/invoices/InvoicesScreen';
import { MoreScreen } from '../features/more/MoreScreen';
import { PaymentsScreen } from '../features/payments/PaymentsScreen';
import { StockScreen } from '../features/stock/StockScreen';
import { Layout, type RouteHandle } from './Layout';
import { NotFoundScreen } from './NotFoundScreen';

const handle = (titleKey: RouteHandle['titleKey']): RouteHandle => ({ titleKey });

export const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { index: true, element: <HomeScreen />, handle: handle('nav.home') },
      { path: 'customers', element: <CustomersScreen />, handle: handle('nav.customers') },
      { path: 'bills', element: <InvoicesScreen />, handle: handle('nav.bills') },
      { path: 'payments', element: <PaymentsScreen />, handle: handle('nav.payments') },
      { path: 'attendance', element: <AttendanceScreen />, handle: handle('nav.attendance') },
      { path: 'stock', element: <StockScreen />, handle: handle('nav.stock') },
      { path: 'closing', element: <ClosingScreen />, handle: handle('nav.closing') },
      { path: 'more', element: <MoreScreen />, handle: handle('nav.more') },
      { path: '*', element: <NotFoundScreen />, handle: handle('screen.notFound.title') },
    ],
  },
]);
