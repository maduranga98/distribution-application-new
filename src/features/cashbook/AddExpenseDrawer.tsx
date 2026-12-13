import { useId, useRef, useState } from 'react';
import { createExpense, uploadReceipt } from '../../data/cashbookWrite';
import { useTeamUsers } from '../../data/useTeamUsers';
import { useVehicles } from '../../data/useVehicles';
import { todayColombo } from '../../lib/dates';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_KEYS,
  isExpenseCategory,
  type ExpenseCategory,
} from '../../lib/expenseCategories';
import { t } from '../../lib/i18n';
import type { Scope } from '../../lib/scope';
import { Button, Drawer, FormField, Input, MoneyInput, Select, Textarea, useToast } from '../../ui';

type Props = {
  open: boolean;
  companyId: string;
  uid: string;
  distributorId: string;
  scope: Scope;
  /** The day shown in the book; the expense starts on it. */
  date: string;
  onClose: () => void;
};

/** Records an expense: category, amount, vehicle, rep, note and an optional receipt photo. */
export function AddExpenseDrawer(props: Props) {
  // Mounted only while open, so the form starts empty every time.
  return props.open ? <ExpenseForm {...props} /> : null;
}

function ExpenseForm({ companyId, uid, distributorId, scope, date, onClose }: Props) {
  const formId = useId();
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const vehicles = useVehicles(companyId, scope);
  const users = useTeamUsers(companyId, scope);
  const [category, setCategory] = useState<ExpenseCategory>('fuel');
  const [amount, setAmount] = useState<number | null>(null);
  const [day, setDay] = useState(date);
  const [vehicleId, setVehicleId] = useState('');
  const [repId, setRepId] = useState('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const vehicleOptions =
    vehicles.status === 'ready'
      ? vehicles.rows.map((row) => ({ value: row.id, label: row.registrationNo }))
      : [];
  const repOptions =
    users.status === 'ready'
      ? users.rows
          .filter((user) => user.role === 'rep')
          .map((user) => ({ value: user.uid, label: user.displayName }))
      : [];

  const submit = async () => {
    if (amount === null || amount <= 0) {
      setError(t('cashbook.expense.error.amount'));
      return;
    }
    if (day === '' || day > todayColombo()) {
      setError(t('cashbook.expense.error.date'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const receiptPath = file ? await uploadReceipt({ companyId, distributorId, file }) : '';
      await createExpense(companyId, uid, {
        distributorId,
        date: day,
        category,
        amount,
        note: note.trim(),
        vehicleId,
        repId,
        receiptPath,
      });
      toast.show(t('cashbook.expense.saved'), { tone: 'success' });
      onClose();
    } catch {
      setError(t('cashbook.expense.error.save'));
      setBusy(false);
    }
  };

  return (
    <Drawer
      open
      onClose={busy ? () => undefined : onClose}
      title={t('cashbook.expense.title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={busy}>
            {t('cashbook.expense.save')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <FormField label={t('cashbook.expense.category')} required>
          <Select
            options={EXPENSE_CATEGORIES.map((value) => ({
              value,
              label: t(EXPENSE_CATEGORY_KEYS[value]),
            }))}
            value={category}
            onChange={(event) => {
              if (isExpenseCategory(event.target.value)) setCategory(event.target.value);
            }}
          />
        </FormField>
        <FormField label={t('cashbook.expense.amount')} required>
          <MoneyInput value={amount} onChange={setAmount} />
        </FormField>
        <FormField label={t('cashbook.expense.date')} required>
          <Input
            type="date"
            max={todayColombo()}
            value={day}
            onChange={(event) => setDay(event.target.value)}
          />
        </FormField>
        <FormField label={t('cashbook.expense.vehicle')}>
          <Select
            placeholder={t('cashbook.expense.none')}
            options={vehicleOptions}
            value={vehicleId}
            onChange={(event) => setVehicleId(event.target.value)}
          />
        </FormField>
        <FormField label={t('cashbook.expense.rep')}>
          <Select
            placeholder={t('cashbook.expense.none')}
            options={repOptions}
            value={repId}
            onChange={(event) => setRepId(event.target.value)}
          />
        </FormField>
        <FormField label={t('cashbook.expense.note')}>
          <Textarea
            rows={2}
            maxLength={300}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </FormField>
        <FormField label={t('cashbook.expense.receipt')}>
          <div className="flex items-center gap-3 text-sm">
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
            <Button variant="secondary" size="sm" onClick={() => fileInput.current?.click()}>
              {t(file ? 'cashbook.expense.receiptChange' : 'cashbook.expense.receiptAdd')}
            </Button>
            {file && <span className="truncate text-neutral-600">{file.name}</span>}
          </div>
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
