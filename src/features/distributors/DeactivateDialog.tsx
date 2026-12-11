import { useState } from 'react';
import { useReadySession } from '../../app/session-context';
import { DeactivationBlockedError, setDistributorActive } from '../../data/distributorsWrite';
import { useOpenOrders } from '../../data/useDistributorDocs';
import {
  deactivationBlockers,
  type DeactivationBlocker,
  type Distributor,
} from '../../lib/distributors';
import { t } from '../../lib/i18n';
import { Button, ConfirmDialog, Modal, Spinner, useToast } from '../../ui';
import { BlockerList } from './BlockerList';

type Props = {
  open: boolean;
  onClose: () => void;
  distributor: Distributor;
};

/** Confirms deactivation, or explains why it is blocked. */
export function DeactivateDialog(props: Props) {
  return props.open ? <Dialog {...props} /> : null;
}

function Dialog({ onClose, distributor }: Props) {
  const session = useReadySession();
  const toast = useToast();
  const orders = useOpenOrders(session.companyId, distributor.id);
  const [saving, setSaving] = useState(false);
  const [serverBlockers, setServerBlockers] = useState<DeactivationBlocker[]>([]);
  const [error, setError] = useState<string | null>(null);

  const liveBlockers =
    orders.status === 'ready'
      ? deactivationBlockers({
          balance: distributor.balance,
          hasOpenOrders: orders.hasOpenOrders,
        })
      : [];
  const blockers = liveBlockers.length > 0 ? liveBlockers : serverBlockers;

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
        active: false,
      });
      toast.show(t('distributors.deactivate.done'), { tone: 'success' });
      onClose();
    } catch (caught) {
      if (caught instanceof DeactivationBlockedError) setServerBlockers(caught.blockers);
      else setError(t('distributors.error.save'));
    } finally {
      setSaving(false);
    }
  };

  if (orders.status === 'loading') {
    return (
      <Modal open onClose={onClose} title={t('distributors.deactivate.checking')} size="sm">
        <div className="flex justify-center py-6 text-neutral-500">
          <Spinner size="lg" />
        </div>
      </Modal>
    );
  }

  if (blockers.length > 0) {
    return (
      <Modal
        open
        onClose={onClose}
        size="sm"
        role="alertdialog"
        title={t('distributors.deactivate.blockedTitle')}
        footer={<Button onClick={onClose}>{t('common.close')}</Button>}
      >
        <div className="pb-2">
          <BlockerList blockers={blockers} />
        </div>
      </Modal>
    );
  }

  return (
    <ConfirmDialog
      open
      destructive
      loading={saving}
      title={t('distributors.deactivate.title', { name: distributor.name })}
      message={error ?? t('distributors.deactivate.body')}
      confirmLabel={t('distributors.deactivate.confirm')}
      onConfirm={() => void confirm()}
      onCancel={onClose}
    />
  );
}
