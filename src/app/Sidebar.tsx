import { NavLink } from 'react-router-dom';
import { t } from '../lib/i18n';
import { useReadySession } from './session-context';
import { visibleGroups } from './navigation';

type SidebarNavProps = {
  /** Icons only, with the label available to screen readers and as a tooltip. */
  collapsed: boolean;
  onNavigate?: () => void;
};

export function SidebarNav({ collapsed, onNavigate }: SidebarNavProps) {
  const { role, company } = useReadySession();
  const groups = visibleGroups(role, company.mode, {
    companySeesShopData: company.companySeesShopData,
  });

  return (
    <nav aria-label={t('nav.label')} className="flex flex-col gap-4 px-3 py-4">
      {groups.map((group, index) => (
        <div key={group.labelKey ?? group.items[0]?.to ?? index} className="flex flex-col gap-0.5">
          {group.labelKey &&
            (collapsed ? (
              <div className="mx-2 mb-1 border-t border-neutral-200" aria-hidden="true" />
            ) : (
              <p className="px-3 pb-1 text-xs font-medium uppercase tracking-wide text-neutral-400">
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
                  `flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${
                    collapsed ? 'justify-center' : ''
                  } ${
                    isActive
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
    <div className="flex h-14 shrink-0 items-center gap-3 border-b border-neutral-200 px-4">
      <span
        className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent-600 text-sm font-bold text-white"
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
      className={`hidden print:hidden shrink-0 flex-col border-r border-neutral-200 bg-white transition-[width] duration-200 md:flex ${
        collapsed ? 'w-16' : 'w-64'
      }`}
    >
      <Brand collapsed={collapsed} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <SidebarNav collapsed={collapsed} />
      </div>
    </aside>
  );
}
