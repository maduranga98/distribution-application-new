import { useState } from 'react';
import { t } from '../../lib/i18n';
import { Button, Modal } from '../../ui';

export type Credentials = {
  /** What the person types to sign in: the rep code for a rep, the email for others. */
  login: string;
  name: string;
  temporaryPassword: string;
  /** Set when the account was made but some routes could not be assigned. */
  routeWarning?: boolean;
};

type Props = {
  credentials: Credentials | null;
  title: string;
  onClose: () => void;
};

/** Shows a temporary password once, with a copy button. It is never stored on the page. */
export function TemporaryPasswordModal({ credentials, title, onClose }: Props) {
  const [copied, setCopied] = useState(false);
  if (!credentials) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(credentials.temporaryPassword);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      description={t('team.password.shownOnce')}
      size="sm"
      footer={<Button onClick={onClose}>{t('team.password.done')}</Button>}
    >
      <dl className="flex flex-col gap-4 pb-2 text-sm">
        <div>
          <dt className="text-neutral-500">{t('team.password.name')}</dt>
          <dd className="font-medium text-neutral-900">{credentials.name}</dd>
        </div>
        <div>
          <dt className="text-neutral-500">{t('team.password.login')}</dt>
          <dd className="font-mono font-medium text-neutral-900">{credentials.login}</dd>
        </div>
        <div>
          <dt className="text-neutral-500">{t('team.password.temporary')}</dt>
          <dd className="mt-1 flex items-center gap-2">
            <code
              className="min-w-0 flex-1 select-all break-all rounded-lg bg-neutral-100 px-3 py-2 font-mono text-base text-neutral-900"
              aria-label={t('team.password.temporary')}
            >
              {credentials.temporaryPassword}
            </code>
            <Button variant="secondary" onClick={() => void copy()}>
              {copied ? t('team.password.copied') : t('team.password.copy')}
            </Button>
          </dd>
        </div>
      </dl>
      <p className="pb-2 text-sm text-neutral-500">{t('team.password.mustChange')}</p>
      {credentials.routeWarning && (
        <p role="alert" className="pb-2 text-sm text-amber-700">
          {t('team.password.routeWarning')}
        </p>
      )}
    </Modal>
  );
}
