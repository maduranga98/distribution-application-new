import { useState } from 'react';
import { createAccount } from '../../data/companyAccountsWrite';
import { ACCOUNT_TYPES, isAccountType, type AccountType } from '../../lib/companyAccounts';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { Button, FormField, Input, Modal, MoneyInput, Select, useToast } from '../../ui';

type Props = { companyId: string; uid: string; onClose: () => void };

export function AccountModal({ companyId, uid, onClose }: Props) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('bank');
  const [openingBalance, setOpeningBalance] = useState<number | null>(0);
  const [openingDate, setOpeningDate] = useState(todayColombo);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (name.trim() === '') return setError(t('accounts.error.name'));
    if (openingDate === '' || openingDate > todayColombo()) {
      return setError(t('accounts.error.date'));
    }
    setBusy(true);
    try {
      await createAccount(companyId, uid, {
        name: name.trim(),
        type,
        openingBalance: openingBalance ?? 0,
        openingDate,
      });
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
      title={t('accounts.cash.add')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button loading={busy} onClick={() => void submit()}>
            {t('accounts.form.save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <FormField label={t('accounts.form.name')} required>
          <Input maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
        </FormField>
        <FormField label={t('accounts.form.type')} required>
          <Select
            options={ACCOUNT_TYPES.map((value) => ({ value, label: t(`accounts.type.${value}`) }))}
            value={type}
            onChange={(event) => {
              if (isAccountType(event.target.value)) setType(event.target.value);
            }}
          />
        </FormField>
        <FormField label={t('accounts.form.openingBalance')} required>
          <MoneyInput value={openingBalance} onChange={setOpeningBalance} />
        </FormField>
        <FormField
          label={t('accounts.form.openingDate')}
          hint={t('accounts.form.openingHint')}
          required
        >
          <Input
            type="date"
            max={todayColombo()}
            value={openingDate}
            onChange={(event) => setOpeningDate(event.target.value)}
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
