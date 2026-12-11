import { useId, useState } from 'react';
import type { CreditWarning } from '../../lib/bills';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { Button, FormField, Modal, Textarea } from '../../ui';

type Props = {
  /** The warning to show, or null while nothing is over the limit. */
  warning: CreditWarning | null;
  /** Called with the reason when the user goes ahead. Throws or rejects to keep the modal open. */
  onProceed: (reason: string) => Promise<void>;
  onClose: () => void;
};

/**
 * "This bill takes the distributor over its credit limit". Shows the numbers
 * and, to a role that may go past the limit, asks for a reason before billing
 * anyway. The override is written to the audit log by the server. Mounted only
 * while there is a warning.
 */
export function CreditOverrideModal(props: Props) {
  return props.warning ? <Dialog {...props} warning={props.warning} /> : null;
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <dt className="text-neutral-500">{label}</dt>
      <dd className={`tabular-nums ${strong ? 'font-semibold text-red-700' : 'text-neutral-900'}`}>
        {value}
      </dd>
    </div>
  );
}

function Dialog({ warning, onProceed, onClose }: Props & { warning: CreditWarning }) {
  const formId = useId();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = reason.trim();

  const submit = async () => {
    if (trimmed === '') {
      setError(t('bills.credit.reasonRequired'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onProceed(trimmed);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('error.generic'));
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={busy ? () => undefined : onClose}
      title={t('bills.credit.title')}
      description={t(
        warning.canOverride ? 'bills.credit.bodyOverride' : 'bills.credit.bodyBlocked',
      )}
      size="md"
      role="alertdialog"
      footer={
        warning.canOverride ? (
          <>
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" type="submit" form={formId} loading={busy}>
              {t('bills.credit.proceed')}
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={onClose}>
            {t('common.close')}
          </Button>
        )
      }
    >
      <dl className="mb-4 divide-y divide-neutral-100 rounded-lg border border-neutral-200 px-4">
        <Row label={t('bills.credit.balance')} value={formatLkr(warning.balance)} />
        <Row label={t('bills.credit.thisBill')} value={formatLkr(warning.billTotal)} />
        <Row label={t('bills.credit.limit')} value={formatLkr(warning.creditLimit)} />
        <Row label={t('bills.credit.overBy')} value={formatLkr(warning.overBy)} strong />
      </dl>
      {warning.canOverride && (
        <form
          id={formId}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <FormField
            label={t('bills.credit.reason')}
            hint={t('bills.credit.reasonHint')}
            required
            error={error ?? undefined}
          >
            <Textarea
              rows={3}
              maxLength={200}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              autoFocus
            />
          </FormField>
        </form>
      )}
    </Modal>
  );
}
