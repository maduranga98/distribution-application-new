import { t } from '../../../lib/i18n';
import { loginDetailsText, type CreatedCompany } from '../../../lib/platform';
import { Button, Card } from '../../../ui';
import { CopyButton } from '../CopyButton';
import { SecretReveal } from '../SecretReveal';

type Props = {
  result: CreatedCompany;
  onOpen: () => void;
  onAnother: () => void;
};

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-sm text-neutral-500">{label}</dt>
      <dd className="mt-0.5 break-all font-mono text-sm text-neutral-900">{value}</dd>
    </div>
  );
}

/** What createCompany returned: the ids, the owner's login and, once, the temporary password. */
export function CreatedCard({ result, onOpen, onAnother }: Props) {
  const details = loginDetailsText(result, `${window.location.origin}/login`);

  return (
    <Card>
      <div role="status" className="mb-5">
        <h2 className="text-lg font-semibold">{t('platform.result.title')}</h2>
        <p className="mt-1 text-sm text-neutral-500">
          {t('platform.result.description', { name: result.companyName })}
        </p>
      </div>

      <dl className="grid gap-4 sm:grid-cols-2">
        <Field label={t('platform.result.companyId')} value={result.companyId} />
        <Field label={t('platform.result.mode')} value={t(`mode.${result.mode}`)} />
        <Field label={t('platform.result.login')} value={result.ownerEmail} />
      </dl>

      <div className="mt-5 flex flex-col gap-4">
        {result.temporaryPassword && (
          <SecretReveal
            label={t('platform.result.password')}
            value={result.temporaryPassword}
            note={t('platform.result.passwordOnce')}
          />
        )}
        {result.credentialMode === 'invite' && (
          <>
            <p className="text-sm text-neutral-700">
              {result.inviteQueued
                ? t('platform.result.inviteQueued', { email: result.ownerEmail })
                : t('platform.result.inviteNotQueued')}
            </p>
            {result.inviteLink && (
              <SecretReveal label={t('platform.result.inviteLink')} value={result.inviteLink} />
            )}
          </>
        )}
      </div>

      <ul className="mt-5 list-disc space-y-1 pl-5 text-sm text-neutral-600">
        <li>{t('platform.result.store')}</li>
        {result.selfDistributorName && (
          <li>{t('platform.result.self', { name: result.selfDistributorName })}</li>
        )}
      </ul>
      {result.logoSaved === false && (
        <p role="alert" className="mt-3 text-sm text-amber-700">
          {t('platform.result.logoWarning')}
        </p>
      )}

      <div className="mt-6 flex flex-wrap gap-2">
        <Button onClick={onOpen}>{t('platform.result.open')}</Button>
        <CopyButton
          text={details}
          label={t('platform.result.copyDetails')}
          copiedLabel={t('platform.copied')}
        />
        <Button variant="ghost" onClick={onAnother}>
          {t('platform.result.another')}
        </Button>
      </div>
    </Card>
  );
}
