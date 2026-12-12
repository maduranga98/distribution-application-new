import { useEffect } from 'react';
import { useRouteError } from 'react-router-dom';
import { reportError } from '../lib/errorReport';
import { t } from '../lib/i18n';

/** Shown by the router when a screen throws while rendering or loading. */
export function RouteError() {
  const error = useRouteError();
  useEffect(() => reportError(error), [error]);
  return (
    <div
      role="alert"
      className="flex h-dvh flex-col items-center justify-center gap-3 p-6 text-center"
    >
      <h1 className="text-lg font-semibold text-neutral-900">{t('error.boundary.title')}</h1>
      <p className="max-w-md text-sm text-neutral-500">{t('error.boundary.body')}</p>
      <div className="flex gap-2">
        <button
          type="button"
          className="inline-flex h-10 items-center rounded-lg bg-accent-600 px-4 text-sm font-medium text-white hover:bg-accent-700"
          onClick={() => window.location.reload()}
        >
          {t('error.boundary.reload')}
        </button>
        <a
          href="/"
          className="inline-flex h-10 items-center rounded-lg border border-neutral-200 px-4 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
        >
          {t('error.boundary.home')}
        </a>
      </div>
    </div>
  );
}
