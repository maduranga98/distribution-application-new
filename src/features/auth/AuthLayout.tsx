import type { ReactNode } from 'react';
import { t } from '../../lib/i18n';

type AuthLayoutProps = {
  title: string;
  subtitle?: string;
  children: ReactNode;
};

/** Centered card used by the sign-in and password reset pages. */
export function AuthLayout({ title, subtitle, children }: AuthLayoutProps) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-neutral-50 p-4">
      <div className="w-full max-w-sm">
        <p className="mb-6 text-center text-sm font-semibold text-accent-700">{t('app.name')}</p>
        <div className="rounded-xl border border-neutral-200 bg-white p-6 sm:p-8">
          <h1 className="text-xl font-semibold text-neutral-900">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-neutral-500">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </main>
  );
}

/** Form-level error banner. */
export function FormError({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
    >
      {message}
    </p>
  );
}
