import { useEffect, useState } from 'react';
import { t } from '../lib/i18n';
import { SessionActions } from './SessionActions';
import { StatusScreen } from './StatusScreen';

/** How long a start-up step may take before the user is told it is stuck. */
const STUCK_AFTER_MS = 20_000;

type SessionLoadingProps = {
  /** 'signIn': waiting for Firebase Auth. 'account': waiting for the company record. */
  step: 'signIn' | 'account';
  signOut: () => Promise<void>;
};

/**
 * The start-up spinner. Neither wait has a time limit of its own and neither
 * reports an error when the server or the browser's saved data never answers,
 * so after a while this names the stuck step and offers a way out. The wait
 * carries on underneath: a slow connection still gets through.
 */
export function SessionLoading({ step, signOut }: SessionLoadingProps) {
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setStuck(true), STUCK_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);

  if (!stuck) return <StatusScreen loading={t('session.loading')} />;

  return (
    <StatusScreen
      title={t(`session.stuck.${step}.title`)}
      description={t('session.stuck.body')}
      action={<SessionActions signOut={signOut} />}
    />
  );
}
