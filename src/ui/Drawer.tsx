import { useId, useRef, type ReactNode } from 'react';
import { t } from '../lib/i18n';
import { IconButton } from './IconButton';
import { CloseIcon } from './icons';
import { useOverlay } from './useOverlay';

type DrawerProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  side?: 'left' | 'right';
};

export function Drawer({ open, onClose, title, children, footer, side = 'right' }: DrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useOverlay(open, onClose, panelRef);

  if (!open) return null;

  return (
    <div className={`fixed inset-0 z-50 flex ${side === 'left' ? 'justify-start' : 'justify-end'}`}>
      <div className="absolute inset-0 bg-neutral-900/40" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative flex h-full w-full max-w-sm flex-col bg-white shadow-xl outline-none"
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-neutral-200 px-4">
          <h2 id={titleId} className="text-base font-semibold">
            {title}
          </h2>
          <IconButton label={t('common.close')} icon={<CloseIcon />} onClick={onClose} />
        </div>
        <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
        {footer && (
          <div className="flex flex-wrap justify-end gap-2 border-t border-neutral-200 p-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
