import { useId, useState } from 'react';
import { createExpense } from '../../data/cashbookWrite';
import type { Expense } from '../../lib/cashbook';
import { formatDate } from '../../lib/dates';
import { EXPENSE_CATEGORY_KEYS } from '../../lib/expenseCategories';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { Button, FormField, Modal, Textarea, useToast } from '../../ui';

type Props = {
  expense: Expense | null;
  companyId: string;
  uid: string;
  /** The day the reversing entry is booked on. */
  today: string;
  onClose: () => void;
};

/**
 * An expense is never edited or deleted. A mistake is put right with a reversing
 * entry of the same shape and a negative amount, with a reason. Mounted only while open.
 */
export function ReverseExpenseModal(props: Props) {
  return props.expense ? <ReverseForm {...props} expense={props.expense} /> : null;
}

function ReverseForm({ expense, companyId, uid, today, onClose }: Props & { expense: Expense }) {
  const formId = useId();
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (reason.trim() === '') {
      setError(t('cashbook.reverse.error.reason'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createExpense(companyId, uid, {
        distributorId: expense.distributorId,
        date: today,
        category: expense.category,
        amount: -expense.amount,
        note: reason.trim(),
        vehicleId: expense.vehicleId,
        repId: expense.repId,
        reversesId: expense.id,
      });
      toast.show(t('cashbook.reverse.saved'), { tone: 'success' });
      onClose();
    } catch {
      setError(t('cashbook.expense.error.save'));
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={busy ? () => undefined : onClose}
      title={t('cashbook.reverse.title')}
      description={t('cashbook.reverse.body', {
        category: t(EXPENSE_CATEGORY_KEYS[expense.category]),
        amount: formatLkr(expense.amount),
        date: formatDate(expense.date),
      })}
      size="sm"
      role="alertdialog"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" type="submit" form={formId} loading={busy}>
            {t('cashbook.reverse.confirm')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <FormField label={t('cashbook.reverse.reason')} required error={error ?? undefined}>
          <Textarea
            rows={2}
            maxLength={300}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            autoFocus
          />
        </FormField>
      </form>
    </Modal>
  );
}
