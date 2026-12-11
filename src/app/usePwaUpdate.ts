import { useEffect } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { t } from '../lib/i18n';
import { useToast } from '../ui/toast-context';

let registered = false;

/**
 * Registers the service worker (autoUpdate: new versions install and take over
 * in the background) and, instead of reloading the page, shows a sticky
 * "Update ready" toast. The page only reloads when the rep taps Reload, so a
 * bill in progress is never lost.
 */
export function usePwaUpdate(): void {
  const { show } = useToast();

  useEffect(() => {
    if (registered) return;
    registered = true;
    registerSW({
      immediate: true,
      onNeedReload() {
        show(t('pwa.updateReady'), {
          durationMs: 0,
          action: { label: t('pwa.reload'), onClick: () => window.location.reload() },
        });
      },
    });
  }, [show]);
}
