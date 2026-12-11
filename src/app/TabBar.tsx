import { Link, useLocation } from 'react-router-dom';
import { t } from '../lib/i18n';
import { TABS } from './navigation';

export function TabBar() {
  const { pathname } = useLocation();

  return (
    <nav
      aria-label={t('nav.primary')}
      className="shrink-0 border-t border-neutral-200 bg-white pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto flex max-w-md">
        {TABS.map((tab) => {
          const active = tab.isActive(pathname);
          const Icon = tab.icon;
          return (
            <li key={tab.to} className="flex-1">
              <Link
                to={tab.to}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium ${
                  active ? 'text-accent-600' : 'text-neutral-500'
                }`}
              >
                <Icon className="size-6" />
                {t(tab.labelKey)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
