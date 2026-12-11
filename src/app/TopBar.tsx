import type { ReactNode } from 'react';
import { t } from '../lib/i18n';
import { MenuIcon } from '../ui/icons';

type TopBarProps = {
  title: string;
  /** Where the per-document / global sync badge will be rendered. */
  syncSlot?: ReactNode;
  onMenu: () => void;
};

export function TopBar({ title, syncSlot, onMenu }: TopBarProps) {
  return (
    <header className="flex min-h-14 shrink-0 items-center gap-2 border-b border-neutral-200 bg-white px-4 pt-[env(safe-area-inset-top)]">
      <h1 className="flex-1 truncate text-lg font-semibold">{title}</h1>
      <div data-slot="sync" aria-label={t('sync.slot')} className="flex items-center">
        {syncSlot}
      </div>
      <button
        type="button"
        onClick={onMenu}
        aria-label={t('nav.menu')}
        className="-mr-2 flex size-11 items-center justify-center rounded-xl text-neutral-700 hover:bg-neutral-100"
      >
        <MenuIcon />
      </button>
    </header>
  );
}
