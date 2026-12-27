import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { saveCollection } from '../../../src/data/rep/repWrite';
import { t } from '../../../src/lib/i18n';
import { formatLkr, toCents } from '../../../src/lib/money';
import { MAX_PAYMENT_CENTS, PAYMENT_METHODS, METHOD_KEYS } from '../../../src/lib/payments';
import { Button } from '../../../src/ui/Button';
import { EmptyState } from '../../../src/ui/EmptyState';
import { FormField } from '../../../src/ui/FormField';
import { Input } from '../../../src/ui/Input';
import { Select } from '../../../src/ui/Select';
import { useToast } from '../../../src/ui/toast-context';
import { useRep } from '../context';
import { Confirm, Header } from '../ui/kit';
import { useEntryBlock, useShop } from '../useShop';

function cents(text: string): number | null {
  try {
    const value = toCents(text);
    return value > 0 && value <= MAX_PAYMENT_CENTS ? value : null;
  } catch {
    return null;
  }
}

const schema = z
  .object({
    amount: z.string().refine((v) => cents(v) !== null, 'repApp.collect.amountInvalid'),
    method: z.enum(PAYMENT_METHODS),
    chequeNo: z.string().trim().max(40),
    chequeDate: z.string(),
    bank: z.string().trim().max(80),
    reference: z.string().trim().max(100),
  })
  .refine((v) => v.method !== 'cheque' || v.chequeNo !== '', {
    path: ['chequeNo'],
    message: 'repApp.required',
  });

type Values = z.infer<typeof schema>;

export function Collect() {
  const { rep, data } = useRep();
  const shop = useShop();
  const block = useEntryBlock(false);
  const navigate = useNavigate();
  const toast = useToast();
  const [confirmed, setConfirmed] = useState<Values | null>(null);
  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      amount: '',
      method: 'cash',
      chequeNo: '',
      chequeDate: data.today,
      bank: '',
      reference: '',
    },
  });
  const method = useWatch({ control, name: 'method' });

  if (!shop) return <EmptyState title={t('repApp.shops.missing')} />;
  if (block) {
    return (
      <>
        <Header title={shop.name} back />
        <EmptyState title={t(block)} />
      </>
    );
  }

  const save = (values: Values) => {
    const amount = cents(values.amount);
    setConfirmed(null);
    if (amount === null) return;
    saveCollection(
      rep,
      shop.name,
      { ...values, amount, customerId: shop.id, note: '' },
      data.openInvoices(shop.id),
    );
    toast.show(t('repApp.collect.saved'), { tone: 'success' });
    navigate(-1);
  };

  return (
    <div>
      <Header title={t('repApp.collect.title', { shop: shop.name })} back />
      <p className="mb-4 text-sm text-neutral-500">
        {t('repApp.shop.balance')}: {formatLkr(shop.balance)}
      </p>
      <form
        onSubmit={(e) => void handleSubmit(setConfirmed)(e)}
        noValidate
        className="flex flex-col gap-4"
      >
        <FormField
          label={t('repApp.collect.amount')}
          error={errors.amount ? t('repApp.collect.amountInvalid') : undefined}
        >
          <Input inputMode="decimal" {...register('amount')} />
        </FormField>
        <FormField label={t('repApp.collect.method')}>
          <Select
            options={PAYMENT_METHODS.map((m) => ({ value: m, label: t(METHOD_KEYS[m]) }))}
            {...register('method')}
          />
        </FormField>
        {method === 'cheque' && (
          <>
            <FormField
              label={t('repApp.collect.chequeNo')}
              error={errors.chequeNo ? t('repApp.required') : undefined}
            >
              <Input {...register('chequeNo')} />
            </FormField>
            <FormField label={t('repApp.collect.chequeDate')}>
              <Input type="date" {...register('chequeDate')} />
            </FormField>
            <FormField label={t('repApp.collect.bank')}>
              <Input {...register('bank')} />
            </FormField>
          </>
        )}
        {method === 'bank_transfer' && (
          <FormField label={t('repApp.collect.reference')}>
            <Input {...register('reference')} />
          </FormField>
        )}
        <Button type="submit" className="h-12">
          {t('repApp.collect.save')}
        </Button>
      </form>
      <Confirm
        open={confirmed !== null}
        message={t('repApp.collect.confirm', {
          amount: formatLkr(cents(confirmed?.amount ?? '') ?? 0),
        })}
        onCancel={() => setConfirmed(null)}
        onConfirm={() => confirmed && save(confirmed)}
      />
    </div>
  );
}
