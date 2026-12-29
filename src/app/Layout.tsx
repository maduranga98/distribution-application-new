import { Suspense, useLayoutEffect, useRef, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { t } from '../lib/i18n';
import { Button } from '../ui/Button';
import { Drawer } from '../ui/Drawer';
import { EmptyState } from '../ui/EmptyState';
import { Spinner } from '../ui/Spinner';
import { SessionActions } from './SessionActions';
import { SessionLoading } from './SessionLoading';
import { Sidebar, SidebarNav } from './Sidebar';
import { StatusScreen } from './StatusScreen';
import { TopBar } from './TopBar';
import { useAuth } from './auth-context';
import { findNavItem, isNavItemVisible } from './navigation';
import { useReadySession, useSession } from './session-context';
import { useMediaQuery } from './useMediaQuery';

function Shell() {
  const { role, company } = useReadySession();
  const { pathname } = useLocation();
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  // null = follow the screen width: collapsed on tablet, expanded on desktop.
  const [collapsedChoice, setCollapsedChoice] = useState<boolean | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const collapsed = collapsedChoice ?? !isDesktop;
  const mainRef = useRef<HTMLElement>(null);

  // The page scrolls inside <main>, which outlives routes: a new page starts at its top.
  useLayoutEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [pathname]);

  const off = useAuth().claims?.off;
  const item = findNavItem(pathname);
  const allowed =
    !item ||
    isNavItemVisible(item, role, company.mode, {
      companySeesShopData: company.companySeesShopData,
      off,
    });

  return (
    <div className="flex h-dvh overflow-hidden bg-neutral-50 print:block print:h-auto print:overflow-visible">
      <Sidebar collapsed={collapsed} />
      <div className="flex min-w-0 flex-1 flex-col print:block">
        <TopBar
          sidebarCollapsed={collapsed}
          onToggleSidebar={() => setCollapsedChoice(!collapsed)}
          onOpenNav={() => setNavOpen(true)}
        />
        {/* `relative` keeps absolutely placed children (screen reader text) inside this scroller. */}
        <main
          ref={mainRef}
          className="relative min-h-0 flex-1 overflow-y-auto p-4 md:p-6 print:overflow-visible print:p-0"
        >
          {allowed ? (
            <Suspense fallback={<Spinner size="lg" label={t('route.loading')} />}>
              <Outlet />
            </Suspense>
          ) : (
            <EmptyState title={t('page.forbidden.title')} description={t('page.forbidden.body')} />
          )}
        </main>
      </div>
      <Drawer open={navOpen} onClose={() => setNavOpen(false)} title={t('app.name')} side="left">
        <SidebarNav collapsed={false} onNavigate={() => setNavOpen(false)} />
      </Drawer>
    </div>
  );
}

export function Layout() {
  const session = useSession();

  switch (session.status) {
    case 'loading':
      // Sign-in is already done by now (RequireAuth), so only the company record is pending.
      return <SessionLoading key="account" step="account" signOut={session.signOut} />;
    case 'signed-out':
      return <Navigate to="/login" replace />;
    case 'no-access':
      return (
        <StatusScreen
          title={t('session.noAccess.title')}
          description={t('session.noAccess.body')}
          action={
            <Button variant="secondary" onClick={() => void session.signOut()}>
              {t('user.signOut')}
            </Button>
          }
        />
      );
    case 'error':
      return (
        <StatusScreen
          title={t('session.error.title')}
          description={session.message}
          action={<SessionActions signOut={session.signOut} />}
        />
      );
    case 'ready':
      return <Shell />;
  }
}
