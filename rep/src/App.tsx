import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { useOnline } from '../../src/app/useOnline';
import { topUpNumbers } from '../../src/data/rep/invoiceNumbers';
import { useOutbox } from '../../src/data/rep/useOutbox';
import { useRepData } from '../../src/data/rep/useRepData';
import { useRepSession } from '../../src/data/rep/useRepSession';
import { reportError } from '../../src/lib/errorReport';
import { t } from '../../src/lib/i18n';
import type { RepIdentity } from '../../src/lib/repDocs';
import { Button } from '../../src/ui/Button';
import { EmptyState } from '../../src/ui/EmptyState';
import { Spinner } from '../../src/ui/Spinner';
import { ToastProvider } from '../../src/ui/Toast';
import { RepContext } from './context';
import { Login } from './screens/Login';
import { Activity } from './screens/Activity';
import { Collect } from './screens/Collect';
import { DayClose } from './screens/DayClose';
import { Home } from './screens/Home';
import { MarketReturn } from './screens/MarketReturn';
import { NewBill } from './screens/NewBill';
import { NewShop } from './screens/NewShop';
import { SalesReturn } from './screens/SalesReturn';
import { Shop } from './screens/Shop';
import { Shops } from './screens/Shops';
import { Stock } from './screens/Stock';
import { BottomNav } from './ui/BottomNav';

// The receipt screen brings jsPDF with it; the service worker still caches it.
const Receipt = lazy(() => import('./screens/Receipt'));

function Loading() {
  return (
    <div className="flex h-dvh items-center justify-center text-accent-600">
      <Spinner size="lg" />
    </div>
  );
}

function Shell({ rep, signOut }: { rep: RepIdentity; signOut: () => Promise<void> }) {
  const data = useRepData(rep);
  const outbox = useOutbox(rep.uid);
  const online = useOnline();

  useEffect(() => {
    if (online) void topUpNumbers(rep).catch(reportError);
  }, [online, rep, data.sales.length]);

  if (data.error) {
    return (
      <EmptyState
        title={t('repApp.loadError')}
        description={data.error}
        action={<Button onClick={() => window.location.reload()}>{t('common.confirm')}</Button>}
      />
    );
  }
  if (data.loading) return <Loading />;

  return (
    <RepContext.Provider value={{ rep, data, outbox, online, signOut }}>
      <div className="mx-auto flex min-h-dvh max-w-lg flex-col">
        {!online && (
          <p role="status" className="bg-amber-500 px-4 py-1.5 text-center text-sm font-medium">
            {t('repApp.offline')}
          </p>
        )}
        <main className="flex-1 px-4 pb-24 pt-4">
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route index element={<Home />} />
              <Route path="stock" element={<Stock />} />
              <Route path="shops" element={<Shops />} />
              <Route path="shops/new" element={<NewShop />} />
              <Route path="shops/:shopId" element={<Shop />} />
              <Route path="shops/:shopId/bill" element={<NewBill />} />
              <Route path="shops/:shopId/return" element={<SalesReturn />} />
              <Route path="shops/:shopId/market-return" element={<MarketReturn />} />
              <Route path="shops/:shopId/collect" element={<Collect />} />
              <Route path="bills/:billId" element={<Receipt />} />
              <Route path="today" element={<Activity />} />
              <Route path="day" element={<DayClose />} />
              <Route path="*" element={<Home />} />
            </Routes>
          </Suspense>
        </main>
        <BottomNav />
      </div>
    </RepContext.Provider>
  );
}

export function App() {
  const { session, signOut } = useRepSession();
  return (
    <ToastProvider>
      <BrowserRouter>
        {session.status === 'loading' && <Loading />}
        {session.status === 'signed-out' && <Login />}
        {session.status === 'blocked' && (
          <EmptyState
            title={t('repApp.name')}
            description={t(`repApp.blocked.${session.reason}`)}
            action={<Button onClick={() => void signOut()}>{t('repApp.signOut')}</Button>}
          />
        )}
        {session.status === 'ready' && (
          <Shell key={session.rep.uid} rep={session.rep} signOut={signOut} />
        )}
      </BrowserRouter>
    </ToastProvider>
  );
}
