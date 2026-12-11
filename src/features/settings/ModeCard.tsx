import { useState } from 'react';
import { useReadySession } from '../../app/session-context';
import { changeCompanyMode } from '../../data/changeCompanyMode';
import { SELF_DISTRIBUTOR_ID } from '../../data/constants';
import { useCollectionPresence } from '../../data/useCollectionPresence';
import type { CompanyMode } from '../../lib/access';
import { t } from '../../lib/i18n';
import { Badge, Button, Card, FormField, Input, Modal, useToast } from '../../ui';

type ModeCardProps = { mode: CompanyMode; canEdit: boolean };

function otherMode(mode: CompanyMode): CompanyMode {
  return mode === 'principal' ? 'direct' : 'principal';
}

function errorText(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  if (code === 'functions/failed-precondition') return t('settings.mode.blocked');
  if (code === 'functions/permission-denied') return t('settings.readOnly');
  return t('error.generic');
}

/** Shows the company mode (read-only) and the guarded way to change it. */
export function ModeCard({ mode, canEdit }: ModeCardProps) {
  const { companyId } = useReadySession();
  const toast = useToast();
  const distributors = useCollectionPresence(companyId, 'distributors', SELF_DISTRIBUTOR_ID);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const target = otherMode(mode);
  const blocked = distributors.status === 'ready' && distributors.present;
  const matches = typed.trim().toLowerCase() === target;

  const close = () => {
    if (saving) return;
    setOpen(false);
    setTyped('');
    setError(null);
  };

  const confirm = async () => {
    setSaving(true);
    setError(null);
    try {
      await changeCompanyMode(target, typed);
      toast.show(t('settings.mode.changed', { mode: t(`mode.${target}`) }), { tone: 'success' });
      setSaving(false);
      setOpen(false);
      setTyped('');
    } catch (caught) {
      setError(errorText(caught));
      setSaving(false);
    }
  };

  return (
    <Card
      title={t('settings.mode.title')}
      actions={<Badge tone="accent">{t(`mode.${mode}`)}</Badge>}
    >
      <p className="text-sm text-neutral-700">{t(`settings.mode.about.${mode}`)}</p>
      <p className="mt-2 text-sm text-neutral-500">{t('settings.mode.readOnlyNote')}</p>

      {canEdit && (
        <div className="mt-4 flex flex-col items-start gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={distributors.status !== 'ready' || blocked}
            onClick={() => setOpen(true)}
          >
            {t('settings.mode.change')}
          </Button>
          {blocked && <p className="text-sm text-amber-700">{t('settings.mode.blocked')}</p>}
          {distributors.status === 'error' && (
            <p role="alert" className="text-sm text-red-600">
              {t('error.generic')}
            </p>
          )}
        </div>
      )}

      <Modal
        open={open}
        onClose={close}
        title={t('settings.mode.dialogTitle', { mode: t(`mode.${target}`) })}
        description={t(`settings.mode.about.${target}`)}
        footer={
          <>
            <Button variant="secondary" onClick={close} disabled={saving}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" loading={saving} disabled={!matches} onClick={confirm}>
              {t('settings.mode.confirm')}
            </Button>
          </>
        }
      >
        <p className="mb-4 text-sm text-neutral-700">{t('settings.mode.warning')}</p>
        <FormField
          label={t('settings.mode.typeToConfirm', { word: target })}
          error={error ?? undefined}
        >
          <Input
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoComplete="off"
            spellCheck={false}
            placeholder={target}
          />
        </FormField>
      </Modal>
    </Card>
  );
}
