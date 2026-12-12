/**
 * One place that every unexpected UI error goes through. Today it writes a
 * structured line to the console; to send errors to a collector, call it from
 * here. It never throws.
 */
export function reportError(error: unknown, context: Record<string, string> = {}): void {
  try {
    const detail =
      error instanceof Error
        ? { name: error.name, message: error.message, stack: error.stack ?? '' }
        : { name: 'NonError', message: String(error), stack: '' };
    console.error('ui-error', { ...detail, ...context, path: window.location.pathname });
  } catch {
    // Reporting must never cause a second failure.
  }
}

/** Reports errors that React cannot catch: async failures and unhandled promise rejections. */
export function installGlobalErrorReporting(): void {
  window.addEventListener('error', (event) => reportError(event.error ?? event.message));
  window.addEventListener('unhandledrejection', (event) => reportError(event.reason));
}
