import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installGlobalErrorReporting, reportError } from '../../src/lib/errorReport';
import { t } from '../../src/lib/i18n';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Root element #root not found');
const mountPoint = root;

installGlobalErrorReporting();

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js').catch(reportError);
}

/** Imported dynamically so a missing Firebase setting shows a message, not a blank page. */
async function start(): Promise<void> {
  try {
    const { App } = await import('./App');
    createRoot(mountPoint).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  } catch (error) {
    reportError(error);
    createRoot(mountPoint).render(
      <div role="alert" className="flex h-dvh items-center justify-center p-6 text-center">
        <p className="text-sm text-neutral-500">{t('error.startup.body')}</p>
      </div>,
    );
  }
}

void start();
