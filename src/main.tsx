import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installGlobalErrorReporting, reportError } from './lib/errorReport';
import { t } from './lib/i18n';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Root element #root not found');
const mountPoint = root;

installGlobalErrorReporting();

/**
 * The app is imported dynamically so that a startup failure (most often a
 * missing Firebase setting, which throws while the Firebase module loads)
 * shows a message instead of a blank page.
 */
async function start(): Promise<void> {
  try {
    const { App } = await import('./app/App');
    createRoot(mountPoint).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  } catch (error) {
    reportError(error);
    createRoot(mountPoint).render(
      <div
        role="alert"
        className="flex h-dvh flex-col items-center justify-center gap-2 p-6 text-center"
      >
        <h1 className="text-lg font-semibold text-neutral-900">{t('error.startup.title')}</h1>
        <p className="max-w-md text-sm text-neutral-500">{t('error.startup.body')}</p>
      </div>,
    );
  }
}

void start();
