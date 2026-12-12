import { useMemo, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import type { FieldError, FieldErrors, Resolver } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { financeErrorMessage, recordDistributorPayment } from '../../data/paymentsApi';
import { useDistributors } from '../../data/useDistributors';
import { useOpenBills } from '../../data/useOpenBills';
import { SELF_DISTRIBUTOR_ID } from '../../data/constants';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { newId } from '../../lib/ids';
import { formatLkr } from '../../lib/money';
import {
  ALLOCATION_PROBLEM_KEYS,
  PAYMENT_METHODS,
  METHOD_KEYS,
  allocatedTotal,
  autoAllocate,
  checkAllocations,
  emptyPaymentForm,
  isPostDated,
  paymentFormSchema,
  toPaymentWrite,
  type OpenBill,
  type PaymentFormValues,
} from '../../lib/payments';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FormField,
  Input,
  MoneyInput,
  PageHeader,
  Select,
  Spinner,
  Textarea,
  useToast,
} from '../../ui';
import { fieldError } from '../settings/fieldError';
import { AllocationTable } from './AllocationTable';
import { useFinanceAccess } from './financeAccess';

type FormValues = Omit<PaymentFormValues, 'amount'> & { amount: number | null };
type Mode = 'auto' | 'manual';

const resolver: Resolver<FormValues> = (values) => {
  const result = paymentFormSchema.safeParse(values);
  if (result.success) return { values: { ...result.data }, errors: {} };
  const errors: Record<string, FieldError> = {};
  for (const issue of result.error.issues) {
    const field = String(issue.path[0] ?? '');
    if (field && !errors[field]) errors[field] = { type: issue.code, message: issue.message };
  }
  return { values: {}, errors: errors as unknown as FieldErrors<FormValues> };
};

const modeButton = (active: boolean) =>
  `h-9 rounded-lg px-3 text-sm font-medium transition-colors ${
    active
      ? 'bg-accent-600 text-white'
      : 'border border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50'
  }`;

/**
 * Record a payment from a distributor: choose the distributor, see its unpaid
 * bills oldest first, enter the amount and method, and share the payment over
 * the bills automatically or by picking them. Cheques take a number, bank and
 * date (a later date is flagged post-dated). The receipt number, the
 * allocations and the balance come from the payment function.
 */
export function RecordPaymentPage() {
  const access = useFinanceAccess();
  const toast = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const distributors = useDistributors(access.canRecord ? access.companyId : null);
  const [paymentId] = useState(() => newId());
  const today = todayColombo();

  const { register, control, handleSubmit, setValue, formState } = useForm<FormValues>({
    resolver,
    defaultValues: { ...emptyPaymentForm(params.get('distributor') ?? ''), amount: null },
    mode: 'onTouched',
  });
  const { errors } = formState;
  const distributorId = useWatch({ control, name: 'distributorId' });
  const amount = useWatch({ control, name: 'amount' }) ?? 0;
  const method = useWatch({ control, name: 'method' });
  const chequeDate = useWatch({ control, name: 'chequeDate' });

  const [mode, setMode] = useState<Mode>('auto');
  const [manual, setManual] = useState<ReadonlyMap<string, number>>(new Map());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = useOpenBills(access.canRecord && distributorId ? access.companyId : null, distributorId || null);
  const bills = useMemo<OpenBill[]>(() => (open.status === 'ready' ? open.bills : []), [open]);

  const options = useMemo(
    () =>
      distributors.status === 'ready'
        ? distributors.distributors
            .filter((item) => item.active && item.id !== SELF_DISTRIBUTOR_ID)
            .map((item) => ({ value: item.id, label: `${item.code} · ${item.name}` }))
        : [],
    [distributors],
  );
  const chosen =
    distributors.status === 'ready'
      ? distributors.distributors.find((item) => item.id === distributorId)
      : undefined;

  const amounts = useMemo<ReadonlyMap<string, number>>(() => {
    if (mode === 'auto') {
      return new Map(autoAllocate(bills, amount).map((row) => [row.invoiceId, row.amount]));
    }
    return new Map([...manual].filter(([id]) => bills.some((bill) => bill.id === id)));
  }, [mode, bills, amount, manual]);
  const allocations = useMemo(
    () =>
      [...amounts].filter(([, value]) => value > 0).map(([invoiceId, value]) => ({ invoiceId, amount: value })),
    [amounts],
  );
  const allocated = allocatedTotal(allocations);
  const onAccount = Math.max(0, amount - allocated);
  const overAllocated = allocated > amount;
  const postDated = method === 'cheque' && isPostDated(chequeDate, today);

  const onToggle = (bill: OpenBill, picked: boolean) =>
    setManual((current) => {
      const next = new Map(current);
      if (!picked) {
        next.delete(bill.id);
        return next;
      }
      const used = [...current.values()].reduce((sum, value) => sum + value, 0);
      next.set(bill.id, Math.min(bill.due, Math.max(0, amount - used) || bill.due));
      return next;
    });
  const onAmount = (bill: OpenBill, cents: number | null) =>
    setManual((current) => new Map(current).set(bill.id, Math.min(bill.due, cents ?? 0)));

  const submit = handleSubmit(async (values) => {
    setError(null);
    const parsed = paymentFormSchema.safeParse(values);
    if (!parsed.success) return;
    const problem = checkAllocations(allocations, bills, parsed.data.amount);
    if (problem) {
      setError(t(ALLOCATION_PROBLEM_KEYS[problem]));
      return;
    }
    setSaving(true);
    try {
      await recordDistributorPayment({
        companyId: access.companyId,
        actor: access.actor,
        id: paymentId,
        write: toPaymentWrite(parsed.data, allocations, today),
      });
      toast.show(t('payments.toast.recorded'), { tone: 'success' });
      navigate(`/payments/${paymentId}`);
    } catch (caught) {
      setError(financeErrorMessage(caught));
      setSaving(false);
    }
  });

  if (!access.canRecord) {
    return (
      <>
        <PageHeader title={t('payments.record.title')} />
        <Card>
          <EmptyState
            title={t(access.direct ? 'payments.record.direct.title' : 'payments.record.forbidden.title')}
            description={t(access.direct ? 'payments.record.direct.body' : 'payments.record.forbidden.body')}
            action={
              <Link to="/payments" className="text-sm font-medium text-accent-700 hover:underline">
                {t('payments.backToList')}
              </Link>
            }
          />
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader title={t('payments.record.title')} description={t('payments.record.description')} />
      <form onSubmit={submit} noValidate className="flex max-w-4xl flex-col gap-6">
        <Card title={t('payments.record.details')}>
          <div className="grid gap-5 sm:grid-cols-2">
            <FormField
              label={t('payments.field.distributor')}
              error={fieldError(errors.distributorId)}
              required
              className="sm:col-span-2"
            >
              <Select
                placeholder={t('payments.field.distributorPlaceholder')}
                options={options}
                disabled={distributors.status !== 'ready'}
                {...register('distributorId', {
                  onChange: () => setManual(new Map()),
                })}
              />
            </FormField>
            {chosen && (
              <p className="text-sm text-neutral-600 sm:col-span-2">
                {t('payments.record.owes', { amount: formatLkr(chosen.balance) })}
              </p>
            )}
            <FormField label={t('payments.field.amount')} error={fieldError(errors.amount)} required>
              <Controller
                control={control}
                name="amount"
                render={({ field }) => (
                  <MoneyInput
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    ref={field.ref}
                  />
                )}
              />
            </FormField>
            <FormField label={t('payments.field.method')} error={fieldError(errors.method)} required>
              <Select
                options={PAYMENT_METHODS.map((value) => ({ value, label: t(METHOD_KEYS[value]) }))}
                {...register('method')}
              />
            </FormField>
            {method === 'cheque' && (
              <>
                <FormField label={t('payments.field.chequeNo')} error={fieldError(errors.chequeNo)} required>
                  <Input maxLength={40} {...register('chequeNo')} />
                </FormField>
                <FormField label={t('payments.field.bank')} error={fieldError(errors.bank)}>
                  <Input maxLength={80} {...register('bank')} />
                </FormField>
                <FormField
                  label={t('payments.field.chequeDate')}
                  hint={t('payments.field.chequeDateHint')}
                  error={fieldError(errors.chequeDate)}
                  required
                >
                  <Input type="date" {...register('chequeDate')} />
                </FormField>
                <div className="flex items-end pb-2">
                  {postDated && <Badge tone="warning">{t('payments.postDated')}</Badge>}
                </div>
              </>
            )}
            {method !== 'cheque' && (
              <FormField
                label={t('payments.field.reference')}
                hint={method === 'bank_transfer' ? undefined : t('payments.field.optional')}
                error={fieldError(errors.reference)}
                required={method === 'bank_transfer'}
                className="sm:col-span-2"
              >
                <Input maxLength={100} {...register('reference')} />
              </FormField>
            )}
            <FormField label={t('payments.field.note')} error={fieldError(errors.note)} className="sm:col-span-2">
              <Textarea rows={2} maxLength={200} {...register('note')} />
            </FormField>
          </div>
        </Card>

        <Card
          title={t('payments.record.bills')}
          flush
          actions={
            <div role="group" aria-label={t('payments.record.mode')} className="flex gap-1.5">
              <button type="button" aria-pressed={mode === 'auto'} className={modeButton(mode === 'auto')} onClick={() => setMode('auto')}>
                {t('payments.mode.auto')}
              </button>
              <button
                type="button"
                aria-pressed={mode === 'manual'}
                className={modeButton(mode === 'manual')}
                onClick={() => {
                  setManual(new Map(amounts));
                  setMode('manual');
                }}
              >
                {t('payments.mode.manual')}
              </button>
            </div>
          }
        >
          {distributorId === '' ? (
            <EmptyState title={t('payments.record.pick.title')} description={t('payments.record.pick.body')} />
          ) : open.status === 'loading' ? (
            <div className="flex justify-center py-12">
              <Spinner />
            </div>
          ) : open.status === 'error' ? (
            <p role="alert" className="px-5 py-6 text-sm text-red-600">
              {open.message}
            </p>
          ) : bills.length === 0 ? (
            <EmptyState title={t('payments.record.noBills.title')} description={t('payments.record.noBills.body')} />
          ) : (
            <AllocationTable
              bills={bills}
              amounts={amounts}
              editable={mode === 'manual'}
              onToggle={onToggle}
              onAmount={onAmount}
            />
          )}
        </Card>

        <Card>
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-neutral-500">{t('payments.summary.amount')}</dt>
              <dd className="text-lg font-semibold tabular-nums">{formatLkr(amount)}</dd>
            </div>
            <div>
              <dt className="text-neutral-500">{t('payments.summary.allocated')}</dt>
              <dd className={`text-lg font-semibold tabular-nums ${overAllocated ? 'text-red-600' : ''}`}>
                {formatLkr(allocated)}
              </dd>
            </div>
            <div>
              <dt className="text-neutral-500">{t('payments.summary.onAccount')}</dt>
              <dd className="text-lg font-semibold tabular-nums">{formatLkr(onAccount)}</dd>
            </div>
          </dl>
          {error && (
            <p role="alert" className="mt-4 text-sm text-red-600">
              {error}
            </p>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setValue('amount', null)} type="button" disabled={saving}>
              {t('payments.record.clear')}
            </Button>
            <Button type="submit" loading={saving}>
              {t('payments.record.save')}
            </Button>
          </div>
        </Card>
      </form>
    </>
  );
}
