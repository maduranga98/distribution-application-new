import { useState } from 'react';
import { useReadySession } from '../../app/session-context';
import { setDistributorActive } from '../../data/distributorsWrite';
import type { Distributor } from '../../lib/distributors';
import { t } from '../../lib/i18n';
import { ConfirmDialog, useToast } from '../../ui';

type Props = {
  open: boolean;
  onClose: () => void;
  distributor: Distributor;
};

export function ReactivateDialog({ open, onClose, distributor }: Props) {
  const session = useReadySession();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setSaving(true);
    setError(null);
    try {
      await setDistributorActive({
        companyId: session.companyId,
        actor: {
          uid: session.user.uid,
          email: session.user.email,
          displayName: session.user.displayName,
          role: session.role,
        },
        distributor,
        active: true,
      });
      toast.show(t('distributors.reactivate.done'), { tone: 'success' });
      onClose();
    } catch {
      setError(t('distributors.error.save'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ConfirmDialog
      open={open}
      loading={saving}
      title={t('distributors.reactivate.title', { name: distributor.name })}
      message={error ?? t('distributors.reactivate.body')}
      confirmLabel={t('distributors.reactivate.action')}
      onConfirm={() => void confirm()}
      onCancel={onClose}
    />
  );
}
