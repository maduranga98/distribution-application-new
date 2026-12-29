import { useState } from 'react';
import { payExpense } from '../../data/companyAccountsWrite';
import type { CompanyAccount, ExpenseRow } from '../../lib/companyAccounts';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { Button, FormField, Input, Modal, Select, useToast } from '../../ui';

type Props = {
  companyId: string;
  uid: string;
  expense: ExpenseRow;
  accounts: readonly Pick<CompanyAccount, 'id' | 'name' | 'active'>[];
  onClose: () => void;
};

export function PayModal({ companyId, uid, expense, accounts, onClose }: Props) {
  const toast = useToast();
  const [accountId, setAccountId] = useState('');
  const [date, setDate] = useState(todayColombo);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (accountId === '') return setError(t('accounts.error.account'));
    if (date === '' || date > todayColombo()) return setError(t('accounts.error.date'));
    setBusy(true);
    try {
      await payExpense(companyId, uid, expense, accountId, date);
      toast.show(t('accounts.form.saved'), { tone: 'success' });
      onClose();
    } catch {
      setError(t('accounts.error.save'));
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={busy ? () => undefined : onClose}
      size="sm"
      title={t('accounts.pay.title', { amount: formatLkr(expense.amount) })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button loading={busy} onClick={() => void submit()}>
            {t('accounts.pay.save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <FormField label={t('accounts.form.account')} required>
          <Select
            placeholder={t('accounts.form.choose')}
            options={accounts
              .filter((account) => account.active)
              .map((account) => ({ value: account.id, label: account.name }))}
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
          />
        </FormField>
        <FormField label={t('accounts.form.date')} required>
          <Input
            type="date"
            max={todayColombo()}
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </FormField>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
