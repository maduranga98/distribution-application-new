import { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { canAccess } from '../lib/access';
import { t } from '../lib/i18n';
import { Button } from '../ui/Button';
import { Drawer } from '../ui/Drawer';
import { EmptyState } from '../ui/EmptyState';
import { Sidebar, SidebarNav } from './Sidebar';
import { StatusScreen } from './StatusScreen';
import { TopBar } from './TopBar';
import { findNavItem } from './navigation';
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

  const item = findNavItem(pathname);
  const allowed = !item || canAccess(item, role, company.mode);

  return (
    <div className="flex h-dvh bg-neutral-50">
      <Sidebar collapsed={collapsed} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          sidebarCollapsed={collapsed}
          onToggleSidebar={() => setCollapsedChoice(!collapsed)}
          onOpenNav={() => setNavOpen(true)}
        />
        <main className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">
          {allowed ? (
            <Outlet />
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
      return <StatusScreen loading={t('session.loading')} />;
    case 'signed-out':
      return (
        <StatusScreen
          title={t('session.signedOut.title')}
          description={t('session.signedOut.body')}
        />
      );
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
      return <StatusScreen title={t('session.error.title')} description={session.message} />;
    case 'ready':
      return <Shell />;
  }
}
