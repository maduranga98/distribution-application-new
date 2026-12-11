import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';

export type PopoverTriggerProps = {
  onClick: () => void;
  'aria-haspopup': 'true';
  'aria-expanded': boolean;
  'aria-controls': string;
};

type PopoverProps = {
  /** Render the button; spread `props` onto it. */
  trigger: (props: PopoverTriggerProps, open: boolean) => ReactNode;
  /** Panel content; call `close` to dismiss. */
  children: (close: () => void) => ReactNode;
  align?: 'left' | 'right';
  className?: string;
};

export function Popover({ trigger, children, align = 'right', className = '' }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      rootRef.current?.querySelector<HTMLElement>('[aria-haspopup]')?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      {trigger(
        {
          onClick: () => setOpen((current) => !current),
          'aria-haspopup': 'true',
          'aria-expanded': open,
          'aria-controls': panelId,
        },
        open,
      )}
      {open && (
        <div
          id={panelId}
          className={`absolute top-full z-30 mt-2 min-w-56 rounded-xl border border-neutral-200 bg-white p-2 shadow-lg ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {children(close)}
        </div>
      )}
    </div>
  );
}
