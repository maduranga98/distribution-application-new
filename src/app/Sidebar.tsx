import { useEffect, useRef } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { t } from '../lib/i18n';
import { useReadySession } from './session-context';
import { useAuth } from './auth-context';
import { visibleGroups } from './navigation';

type SidebarNavProps = {
  /** Icons only, with the label available to screen readers and as a tooltip. */
  collapsed: boolean;
  /** Render for the dark teal sidebar; the default suits a light surface. */
  dark?: boolean;
  onNavigate?: () => void;
};

export function SidebarNav({ collapsed, dark = false, onNavigate }: SidebarNavProps) {
  const { role, company } = useReadySession();
  const off = useAuth().claims?.off;
  const groups = visibleGroups(role, company.mode, {
    off,
    companySeesShopData: company.companySeesShopData,
  });
  const navRef = useRef<HTMLElement>(null);
  const { pathname } = useLocation();

  // The menu is taller than most screens: keep the current page's entry in sight.
  useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
  }, [pathname]);

  return (
    <nav ref={navRef} aria-label={t('nav.label')} className="flex flex-col gap-3 px-3 py-3">
      {groups.map((group, index) => (
        <div key={group.labelKey ?? group.items[0]?.to ?? index} className="flex flex-col gap-0.5">
          {group.labelKey &&
            (collapsed ? (
              <div
                className={`mx-2 mb-1 border-t ${dark ? 'border-white/15' : 'border-neutral-200'}`}
                aria-hidden="true"
              />
            ) : (
              <p
                className={`px-3 pb-1 text-xs font-medium uppercase tracking-wide ${
                  dark ? 'text-white/50' : 'text-neutral-400'
                }`}
              >
                {t(group.labelKey)}
              </p>
            ))}
          {group.items.map((item) => {
            const Icon = item.icon;
            const label = t(item.titleKey);
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onClick={onNavigate}
                title={collapsed ? label : undefined}
                className={({ isActive }) =>
                  `flex h-9 shrink-0 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${
                    collapsed ? 'justify-center' : ''
                  } ${
                    dark
                      ? isActive
                        ? 'bg-white/15 text-white'
                        : 'text-white/75 hover:bg-white/10 hover:text-white'
                      : isActive
                        ? 'bg-accent-50 text-accent-700'
                        : 'text-neutral-700 hover:bg-neutral-100'
                  }`
                }
              >
                <Icon className="size-5 shrink-0" />
                <span className={collapsed ? 'sr-only' : 'truncate'}>{label}</span>
              </NavLink>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

export function Brand({ collapsed }: { collapsed: boolean }) {
  return (
    <div className="flex h-14 shrink-0 items-center gap-3 border-b border-white/15 px-4 text-white">
      <span
        className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white text-sm font-bold text-accent-700"
        aria-hidden="true"
      >
        D
      </span>
      {!collapsed && <span className="truncate text-sm font-semibold">{t('app.name')}</span>}
    </div>
  );
}

export function Sidebar({ collapsed }: { collapsed: boolean }) {
  return (
    <aside
      className={`hidden print:hidden shrink-0 flex-col bg-accent-700 transition-[width] duration-200 md:flex ${
        collapsed ? 'w-16' : 'w-64'
      }`}
    >
      <Brand collapsed={collapsed} />
      <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <SidebarNav collapsed={collapsed} dark />
      </div>
    </aside>
  );
}
