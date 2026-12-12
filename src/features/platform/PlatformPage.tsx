import { useState } from 'react';
import { useAuth } from '../../app/auth-context';
import { resetDemoCompany, type DemoResetResult } from '../../data/platformApi';
import { t } from '../../lib/i18n';
import { Button, Card, ConfirmDialog, PageHeader } from '../../ui';

type State =
  | { status: 'idle' }
  | { status: 'working' }
  | { status: 'done'; result: DemoResetResult }
  | { status: 'failed'; message: string };

/** The platform administrator's home: the demo company and its reset button. */
export function PlatformPage() {
  const { signOut } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [state, setState] = useState<State>({ status: 'idle' });

  async function reset() {
    setConfirming(false);
    setState({ status: 'working' });
    try {
      setState({ status: 'done', result: await resetDemoCompany() });
    } catch (error) {
      setState({
        status: 'failed',
        message: error instanceof Error ? error.message : t('platform.demo.failed'),
      });
    }
  }

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-6">
      <PageHeader
        title={t('platform.title')}
        description={t('platform.subtitle')}
        actions={
          <Button variant="secondary" onClick={() => void signOut()}>
            {t('user.signOut')}
          </Button>
        }
      />
      <Card>
        <h2 className="text-base font-medium text-neutral-900">{t('platform.demo.title')}</h2>
        <p className="mt-1 text-sm text-neutral-500">{t('platform.demo.body')}</p>
        <div className="mt-4">
          <Button
            variant="danger"
            loading={state.status === 'working'}
            onClick={() => setConfirming(true)}
          >
            {t('platform.demo.reset')}
          </Button>
        </div>
        {state.status === 'working' && (
          <p role="status" className="mt-3 text-sm text-neutral-500">
            {t('platform.demo.resetting')}
          </p>
        )}
        {state.status === 'failed' && (
          <p role="alert" className="mt-3 text-sm text-red-600">
            {state.message}
          </p>
        )}
        {state.status === 'done' && (
          <dl role="status" className="mt-4 space-y-1 text-sm">
            <p className="text-neutral-900">{t('platform.demo.done')}</p>
            <p className="text-neutral-500">
              {t('platform.demo.counts', {
                distributors: state.result.counts.distributors,
                products: state.result.counts.products,
                customers: state.result.counts.customers,
                orders: state.result.counts.orders,
              })}
            </p>
            <div className="flex gap-2">
              <dt className="text-neutral-500">{t('platform.demo.owner')}</dt>
              <dd data-testid="demo-owner-email">{state.result.ownerEmail}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-neutral-500">{t('platform.demo.password')}</dt>
              <dd data-testid="demo-owner-password">{state.result.ownerPassword}</dd>
            </div>
          </dl>
        )}
      </Card>
      <ConfirmDialog
        open={confirming}
        title={t('platform.demo.confirmTitle')}
        message={t('platform.demo.confirmBody')}
        confirmLabel={t('platform.demo.confirm')}
        destructive
        onConfirm={() => void reset()}
        onCancel={() => setConfirming(false)}
      />
    </main>
  );
}
