import { Link, useLocation } from 'react-router-dom';
import { t } from '../../lib/i18n';
import { PLATFORM_NAV } from './navItems';

export function PlatformNav({ onNavigate }: { onNavigate?: () => void }) {
  const { pathname } = useLocation();

  return (
    <nav aria-label={t('platform.nav.label')} className="flex flex-col gap-0.5 px-3 py-4">
      {PLATFORM_NAV.map((item) => {
        const Icon = item.icon;
        const active = item.match(pathname);
        return (
          <Link
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            className={`flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${
              active ? 'bg-accent-50 text-accent-700' : 'text-neutral-700 hover:bg-neutral-100'
            }`}
          >
            <Icon className="size-5 shrink-0" />
            <span className="truncate">{t(item.titleKey)}</span>
          </Link>
        );
      })}
    </nav>
  );
}
