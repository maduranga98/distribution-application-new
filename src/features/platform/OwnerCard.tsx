import { useState } from 'react';
import { resetOwnerPassword } from '../../data/platformApi';
import { t } from '../../lib/i18n';
import type { PlatformCompany } from '../../lib/platform';
import { Button, Card, ConfirmDialog, Modal, useToast } from '../../ui';
import { platformErrorMessage } from './errors';
import { SecretReveal } from './SecretReveal';

type Revealed = { email: string; password: string };

/** The owner of the company, and resetting their password. */
export function OwnerCard({ company }: { company: PlatformCompany }) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revealed, setRevealed] = useState<Revealed | null>(null);

  const reset = async () => {
    setBusy(true);
    try {
      const result = await resetOwnerPassword(company.id);
      setConfirming(false);
      setRevealed({ email: result.ownerEmail, password: result.temporaryPassword });
    } catch (error) {
      setConfirming(false);
      toast.show(platformErrorMessage(error, 'error.generic'), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title={t('platform.owner.title')}
      actions={
        <Button variant="secondary" size="sm" onClick={() => setConfirming(true)}>
          {t('platform.owner.reset')}
        </Button>
      }
    >
      <p className="text-sm font-medium text-neutral-900">{company.ownerName}</p>
      <p className="text-sm text-neutral-500">{company.ownerEmail}</p>

      <ConfirmDialog
        open={confirming}
        title={t('platform.owner.resetTitle')}
        message={t('platform.owner.resetBody', { name: company.ownerName || company.ownerEmail })}
        confirmLabel={t('platform.owner.resetConfirm')}
        destructive
        loading={busy}
        onConfirm={() => void reset()}
        onCancel={() => setConfirming(false)}
      />
      <Modal
        open={revealed !== null}
        onClose={() => setRevealed(null)}
        title={t('platform.owner.resetDone')}
        description={
          revealed ? t('platform.owner.resetDoneBody', { email: revealed.email }) : undefined
        }
        size="sm"
        footer={<Button onClick={() => setRevealed(null)}>{t('platform.owner.done')}</Button>}
      >
        {revealed && (
          <div className="pb-2">
            <SecretReveal
              label={t('platform.result.password')}
              value={revealed.password}
              note={t('platform.result.passwordOnce')}
            />
          </div>
        )}
      </Modal>
    </Card>
  );
}
