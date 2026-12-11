import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { t } from '../lib/i18n';
import { IconButton } from './IconButton';
import { CloseIcon } from './icons';
import { ToastContext, type ToastApi, type ToastOptions, type ToastTone } from './toast-context';

type ToastItem = { id: number; message: string; options: ToastOptions };

const DEFAULT_DURATION_MS = 4000;

const TONE_BAR: Record<ToastTone, string> = {
  neutral: 'bg-neutral-400',
  success: 'bg-green-500',
  error: 'bg-red-500',
};

function ToastView({ item, onDismiss }: { item: ToastItem; onDismiss: (id: number) => void }) {
  const { id, message, options } = item;
  const duration = options.durationMs ?? DEFAULT_DURATION_MS;

  useEffect(() => {
    if (duration <= 0) return;
    const timer = window.setTimeout(() => onDismiss(id), duration);
    return () => window.clearTimeout(timer);
  }, [id, duration, onDismiss]);

  return (
    <div className="pointer-events-auto flex items-stretch overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-lg">
      <span className={`w-1 ${TONE_BAR[options.tone ?? 'neutral']}`} aria-hidden="true" />
      <p className="flex-1 px-3 py-3 text-sm text-neutral-900">{message}</p>
      <IconButton
        label={t('common.dismiss')}
        icon={<CloseIcon className="size-4" />}
        onClick={() => onDismiss(id)}
        className="m-1"
      />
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
        className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0"
      >
        {items.map((item) => (
          <ToastView key={item.id} item={item} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}
