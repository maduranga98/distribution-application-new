import { useState } from 'react';
import { Outlet, useMatches } from 'react-router-dom';
import { t, type MessageKey } from '../lib/i18n';
import { Sheet } from '../ui/Sheet';
import { ModuleLinks } from './ModuleLinks';
import { TabBar } from './TabBar';
import { TopBar } from './TopBar';
import { usePwaUpdate } from './usePwaUpdate';

export type RouteHandle = { titleKey: MessageKey };

function isRouteHandle(value: unknown): value is RouteHandle {
  return typeof value === 'object' && value !== null && 'titleKey' in value;
}

function useRouteTitle(): string {
  const matches = useMatches();
  for (let i = matches.length - 1; i >= 0; i--) {
    const handle = matches[i]?.handle;
    if (isRouteHandle(handle)) return t(handle.titleKey);
  }
  return t('app.name');
}

export function Layout() {
  const title = useRouteTitle();
  const [menuOpen, setMenuOpen] = useState(false);
  usePwaUpdate();

  return (
    <div className="mx-auto flex h-dvh max-w-md flex-col bg-white">
      <TopBar title={title} onMenu={() => setMenuOpen(true)} />
      <main className="min-h-0 flex-1 overflow-y-auto">
        <Outlet />
      </main>
      <TabBar />
      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title={t('nav.menu')}>
        <ModuleLinks onNavigate={() => setMenuOpen(false)} />
      </Sheet>
    </div>
  );
}
