import { t } from '../lib/i18n';
import { Badge } from '../ui/Badge';
import { IconButton } from '../ui/IconButton';
import { MenuIcon, PanelIcon } from '../ui/icons';
import { useReadySession } from './session-context';
import { NotificationBell } from './NotificationBell';
import { UserMenu } from './UserMenu';

type TopBarProps = {
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  onOpenNav: () => void;
};

export function TopBar({ sidebarCollapsed, onToggleSidebar, onOpenNav }: TopBarProps) {
  const { company } = useReadySession();
  const modeLabel = t(`mode.${company.mode}`);

  return (
    <header className="print:hidden flex h-14 shrink-0 items-center gap-2 border-b border-neutral-200 bg-white px-4">
      <IconButton
        label={t('nav.openMenu')}
        icon={<MenuIcon />}
        onClick={onOpenNav}
        className="md:hidden"
      />
      <IconButton
        label={sidebarCollapsed ? t('nav.expand') : t('nav.collapse')}
        icon={<PanelIcon />}
        onClick={onToggleSidebar}
        className="max-md:hidden"
      />
      <h2 className="min-w-0 flex-1 truncate text-base font-semibold">{company.name}</h2>
      <Badge tone="accent" className="shrink-0 max-sm:hidden">
        <span aria-label={t('mode.label', { mode: modeLabel })}>{modeLabel}</span>
      </Badge>
      <NotificationBell />
      <UserMenu />
    </header>
  );
}
