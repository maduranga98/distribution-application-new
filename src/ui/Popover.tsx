import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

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

/** Space between the panel and its trigger, and the least space to the screen edge. */
const GAP = 8;

export function Popover({ trigger, children, align = 'right', className = '' }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const close = useCallback(() => setOpen(false), []);

  // The panel is fixed to the screen, so a scrolling table or dialog can't cut it off.
  // It opens upwards when there is no room below.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const panel = panelRef.current;
    if (!open || !root || !panel) return;
    const anchor = root.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = panel;
    const screenWidth = document.documentElement.clientWidth;
    const screenHeight = window.innerHeight;
    let top = anchor.bottom + GAP;
    if (top + height > screenHeight - GAP) {
      const above = anchor.top - GAP - height;
      top = above >= GAP ? above : Math.max(GAP, screenHeight - GAP - height);
    }
    const preferred = align === 'right' ? anchor.right - width : anchor.left;
    const left = Math.max(GAP, Math.min(preferred, screenWidth - GAP - width));
    panel.style.top = `${top}px`;
    panel.style.left = `${left}px`;
  });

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
    // A fixed panel would drift from its button once the page behind it moves.
    const onScroll = (event: Event) => {
      if (!panelRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [open, close]);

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
          ref={panelRef}
          id={panelId}
          className="fixed z-30 max-h-[calc(100dvh-1rem)] min-w-56 overflow-y-auto overscroll-contain rounded-xl border border-neutral-200 bg-white p-2 text-left font-normal shadow-lg"
        >
          {children(close)}
        </div>
      )}
    </div>
  );
}
