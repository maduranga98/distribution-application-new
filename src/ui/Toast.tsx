import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { t } from '../lib/i18n';
import { ToastContext, type ToastApi, type ToastOptions } from './toast-context';

type ToastItem = { id: number; message: string; options: ToastOptions };

const DEFAULT_DURATION_MS = 4000;

function ToastView({ item, onDismiss }: { item: ToastItem; onDismiss: (id: number) => void }) {
  const { id, message, options } = item;
  const duration = options.durationMs ?? DEFAULT_DURATION_MS;

  useEffect(() => {
    if (duration <= 0) return;
    const timer = window.setTimeout(() => onDismiss(id), duration);
    return () => window.clearTimeout(timer);
  }, [id, duration, onDismiss]);

  return (
    <div className="pointer-events-auto flex items-center gap-1 rounded-xl bg-neutral-900 py-1 pl-4 pr-1 text-sm text-white shadow-lg">
      <span className="flex-1 py-2">{message}</span>
      {options.action && (
        <button
          type="button"
          onClick={() => {
            options.action?.onClick();
            onDismiss(id);
          }}
          className="min-h-11 rounded-lg px-3 font-semibold text-accent-100 hover:bg-white/10"
        >
          {options.action.label}
        </button>
      )}
      <button
        type="button"
        onClick={() => onDismiss(id)}
        aria-label={t('common.dismiss')}
        className="min-h-11 min-w-11 rounded-lg text-lg leading-none text-neutral-300 hover:bg-white/10"
      >
        ×
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  const show = useCallback((message: string, options: ToastOptions = {}) => {
    const id = nextId.current++;
    setItems((current) => [...current, { id, message, options }]);
    return id;
  }, []);

  const api = useMemo<ToastApi>(() => ({ show, dismiss }), [show, dismiss]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 mx-auto flex w-full max-w-md flex-col gap-2 px-3"
      >
        {items.map((item) => (
          <ToastView key={item.id} item={item} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}
