import { createContext, useContext } from 'react';

export type ToastAction = { label: string; onClick: () => void };

export type ToastOptions = {
  action?: ToastAction;
  /** Auto-dismiss delay in ms. 0 keeps the toast until dismissed. Default 4000. */
  durationMs?: number;
};

export type ToastApi = {
  show: (message: string, options?: ToastOptions) => number;
  dismiss: (id: number) => void;
};

export const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast must be used inside <ToastProvider>');
  return api;
}
