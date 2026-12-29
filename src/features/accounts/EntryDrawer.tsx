import { useId, useState } from 'react';
import { createEntry } from '../../data/companyAccountsWrite';
import {
  CATEGORY_KEYS,
  COMPANY_CATEGORIES,
  ENTRY_KIND_KEYS,
  NEW_ENTRY_KINDS,
  isCompanyCategory,
  isNewEntryKind,
  type AccountBalance,
  type CompanyCategory,
  type NewEntryKind,
} from '../../lib/companyAccounts';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import {
  Button,
  Checkbox,
  Drawer,
  FormField,
  Input,
  MoneyInput,
  Select,
  Textarea,
  useToast,
} from '../../ui';

type Props = {
  companyId: string;
  uid: string;
  accounts: readonly AccountBalance[];
  onClose: () => void;
};

/** Records money: an expense (paid or to pay), other income, a transfer or owner money. */
export function EntryDrawer({ companyId, uid, accounts, onClose }: Props) {
  const formId = useId();
  const toast = useToast();
  const [kind, setKind] = useState<NewEntryKind>('expense');
  const [amount, setAmount] = useState<number | null>(null);
  const [date, setDate] = useState(todayColombo);
  const [category, setCategory] = useState<CompanyCategory>('salaries');
  const [payee, setPayee] = useState('');
  const [vat, setVat] = useState<number | null>(null);
  const [payLater, setPayLater] = useState(accounts.length === 0);
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const expense = kind === 'expense';
  const later = expense && payLater;
  const options = accounts
    .filter((account) => account.active)
    .map((account) => ({ value: account.id, label: account.name }));
  const incoming = kind === 'income' || kind === 'owner_in';

  const submit = async () => {
    if (amount === null || amount <= 0) return setError(t('accounts.error.amount'));
    if (date === '' || date > todayColombo()) return setError(t('accounts.error.date'));
    if (!later && accountId === '') return setError(t('accounts.error.account'));
    if (kind === 'transfer' && (toAccountId === '' || toAccountId === accountId)) {
      return setError(t('accounts.error.sameAccount'));
    }
    if (expense && (vat ?? 0) > amount) return setError(t('accounts.error.vat'));
    setBusy(true);
    setError(null);
    try {
      await createEntry(companyId, uid, {
        kind,
        date,
        amount,
        accountId: later ? '' : accountId,
        toAccountId: kind === 'transfer' ? toAccountId : '',
        category: expense ? category : '',
        payee: expense ? payee.trim() : '',
        note: note.trim(),
        vat: expense ? (vat ?? 0) : 0,
        dueDate: later ? dueDate : '',
      });
      toast.show(t('accounts.form.saved'), { tone: 'success' });
      onClose();
    } catch {
      setError(t('accounts.error.save'));
      setBusy(false);
    }
  };

  return (
    <Drawer
      open
      onClose={busy ? () => undefined : onClose}
      title={t('accounts.record')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={busy}>
            {t('accounts.form.save')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="flex flex-col gap-4 p-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <FormField label={t('accounts.form.kind')} required>
          <Select
            options={NEW_ENTRY_KINDS.map((value) => ({
              value,
              label: t(ENTRY_KIND_KEYS[value]),
            }))}
            value={kind}
            onChange={(event) => {
              if (isNewEntryKind(event.target.value)) setKind(event.target.value);
            }}
          />
        </FormField>
        {expense && (
          <FormField label={t('accounts.form.category')} required>
            <Select
              options={COMPANY_CATEGORIES.map((value) => ({
                value,
                label: t(CATEGORY_KEYS[value]),
              }))}
              value={category}
              onChange={(event) => {
                if (isCompanyCategory(event.target.value)) setCategory(event.target.value);
              }}
            />
          </FormField>
        )}
        {expense && category === 'stock_purchase' && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
            {t('accounts.form.usePurchasing')}
          </p>
        )}
        <FormField label={t('accounts.form.amount')} required>
          <MoneyInput value={amount} onChange={setAmount} />
        </FormField>
        <FormField label={t('accounts.form.date')} required>
          <Input
            type="date"
            max={todayColombo()}
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </FormField>
        {expense && (
          <>
            <FormField label={t('accounts.form.payee')}>
              <Input
                maxLength={120}
                value={payee}
                onChange={(event) => setPayee(event.target.value)}
              />
            </FormField>
            <FormField label={t('accounts.form.vat')}>
              <MoneyInput value={vat} onChange={setVat} />
            </FormField>
            <Checkbox
              label={t('accounts.form.payLater')}
              checked={payLater}
              onChange={(event) => setPayLater(event.target.checked)}
            />
          </>
        )}
        {later ? (
          <FormField label={t('accounts.form.dueDate')}>
            <Input
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
            />
          </FormField>
        ) : (
          <FormField
            label={t(incoming ? 'accounts.form.accountIn' : 'accounts.form.account')}
            required
          >
            <Select
              placeholder={t('accounts.form.choose')}
              options={options}
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
            />
          </FormField>
        )}
        {kind === 'transfer' && (
          <FormField label={t('accounts.form.toAccount')} required>
            <Select
              placeholder={t('accounts.form.choose')}
              options={options}
              value={toAccountId}
              onChange={(event) => setToAccountId(event.target.value)}
            />
          </FormField>
        )}
        <FormField label={t('accounts.form.note')}>
          <Textarea
            rows={2}
            maxLength={300}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </FormField>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
      </form>
    </Drawer>
  );
}
