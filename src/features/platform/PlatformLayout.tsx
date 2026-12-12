import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { t } from '../../lib/i18n';
import { Button, Drawer, IconButton } from '../../ui';
import { MenuIcon, SwitchIcon } from '../../ui/icons';
import { PlatformNav } from './PlatformNav';
import { PlatformUserMenu } from './PlatformUserMenu';
import { SwitchCompanyModal } from './SwitchCompanyModal';

/**
 * The shell for platform admins. A platform admin belongs to no company, so
 * the company sidebar is replaced by this small one.
 */
export function PlatformLayout() {
  const [navOpen, setNavOpen] = useState(false);
  const [switching, setSwitching] = useState(false);

  return (
    <div className="flex h-dvh bg-neutral-50">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-neutral-200 bg-white md:flex">
        <div className="flex h-14 shrink-0 items-center gap-3 border-b border-neutral-200 px-4">
          <span
            className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent-600 text-sm font-bold text-white"
            aria-hidden="true"
          >
            P
          </span>
          <span className="truncate text-sm font-semibold">{t('platform.title')}</span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <PlatformNav />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-neutral-200 bg-white px-4">
          <IconButton
            label={t('nav.openMenu')}
            icon={<MenuIcon />}
            onClick={() => setNavOpen(true)}
            className="md:hidden"
          />
          <h2 className="min-w-0 flex-1 truncate text-base font-semibold md:invisible">
            {t('platform.title')}
          </h2>
          <Button variant="secondary" onClick={() => setSwitching(true)}>
            <SwitchIcon className="size-4" />
            {t('platform.switch.button')}
          </Button>
          <PlatformUserMenu />
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">
          <Outlet />
        </main>
      </div>

      <Drawer
        open={navOpen}
        onClose={() => setNavOpen(false)}
        title={t('platform.title')}
        side="left"
      >
        <PlatformNav onNavigate={() => setNavOpen(false)} />
      </Drawer>
      <SwitchCompanyModal open={switching} onClose={() => setSwitching(false)} />
    </div>
  );
}
