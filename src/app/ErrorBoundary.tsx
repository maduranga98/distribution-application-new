import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportError } from '../lib/errorReport';
import { t } from '../lib/i18n';

type Props = {
  children: ReactNode;
  /** Changing this value (for example the URL) clears a shown error, so navigating away recovers. */
  resetKey?: string;
};

type State = { failed: boolean; resetKey: string | undefined };

/**
 * The last line of defence: any error thrown while rendering shows a calm
 * message with a way back, never a blank page. The error is logged with its
 * component stack so it can be found in the browser console and in any
 * error collector wired to window.onerror.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    if (props.resetKey !== state.resetKey) return { failed: false, resetKey: props.resetKey };
    return null;
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    reportError(error, { componentStack: info.componentStack ?? '' });
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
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
}
