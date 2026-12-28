import { useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useReadySession, type ReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { loadingErrorMessage, postLoading } from '../../data/loadingApi';
import { fetchVehicleSales } from '../../data/loadingQueries';
import { saveLoadingDraft } from '../../data/loadingWrite';
import { useLoading, useLoadings } from '../../data/useLoadings';
import { useProducts } from '../../data/useProducts';
import { useStockBalances } from '../../data/useStock';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import {
  buildLines,
  capLines,
  checkLines,
  copyLastLoading,
  emptyLoadingValues,
  fillFromSales,
  hasShortage,
  linesValue,
  loadingFormSchema,
  locationStock,
  previousDay,
  toFormValues,
  type Loading,
  type LoadingFormValues,
  type QtyLine,
} from '../../lib/loading';
import { formatLkr } from '../../lib/money';
import { selectableProducts } from '../../lib/stockProducts';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  FormField,
  Input,
  PageHeader,
  Select,
  Spinner,
  Textarea,
  useToast,
} from '../../ui';
import { fieldError } from '../settings/fieldError';
import { LoadTargetModal } from './LoadTargetModal';
import { LoadingLinesEditor } from './LoadingLinesEditor';
import { useLoadingNames } from './useLoadingNames';

/** Create a loading (/loading/new) or edit a draft (/loading/:id/edit). */
export function LoadingFormPage() {
  const { id = null } = useParams();
  const session = useReadySession();
  const loading = useLoading(session.companyId, id);

  if (id === null) return <LoadingForm key="new" session={session} loading={null} />;
  if (loading.status === 'loading') return <Busy />;
  if (loading.status === 'error') return <Failure message={loading.message} />;
  if (loading.status === 'missing') return <Failure message={t('loading.notFound')} />;
  if (loading.value.status !== 'draft') return <Navigate to={`/loading/${id}`} replace />;
  return <LoadingForm key={id} session={session} loading={loading.value} />;
}

function Busy() {
  return (
    <div className="flex justify-center py-24">
      <Spinner />
    </div>
  );
}

function Failure({ message }: { message: string }) {
  return (
    <Card>
      <EmptyState title={t('loading.loadError')} description={message} />
    </Card>
  );
}

type FormProps = { session: ReadySession; loading: Loading | null };

function LoadingForm({ session, loading }: FormProps) {
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();
  const canWrite = useCan('loading.write');
  const distributorId = session.distributorId ?? '';
  const names = useLoadingNames(distributorId === '' ? null : distributorId);
  const products = useProducts(session.companyId);
  const balances = useStockBalances(session.companyId, distributorId === '' ? null : distributorId);
  const history = useLoadings(session.companyId, distributorId === '' ? null : distributorId);

  const vehicles = useMemo(
    () => names.vehicles.filter((vehicle) => vehicle.active || vehicle.id === loading?.vehicleId),
    [names.vehicles, loading?.vehicleId],
  );

  const initial = useMemo<LoadingFormValues>(() => {
    if (loading) return toFormValues(loading);
    const wanted = params.get('vehicle') ?? '';
    return {
      ...emptyLoadingValues(todayColombo()),
      vehicleId: vehicles.some((vehicle) => vehicle.id === wanted) ? wanted : '',
      repId: vehicles.find((vehicle) => vehicle.id === wanted)?.repId ?? '',
    };
  }, [loading, params, vehicles]);

  const form = useForm<LoadingFormValues>({
    resolver: zodResolver(loadingFormSchema),
    defaultValues: initial,
    mode: 'onTouched',
  });
  const {
    control,
    register,
    handleSubmit,
    setValue,
    setError,
    formState: { errors, isDirty },
  } = form;
  const { fields, append, remove, replace } = useFieldArray({ control, name: 'lines' });
  const lines = useWatch({ control, name: 'lines' });
  const vehicleId = useWatch({ control, name: 'vehicleId' });
  const date = useWatch({ control, name: 'date' });

  const [busy, setBusy] = useState<'draft' | 'post' | 'fill' | null>(null);
  const [pending, setPending] = useState<LoadingFormValues | null>(null);
  const [discard, setDiscard] = useState(false);
  const [replacing, setReplacing] = useState<(() => void) | null>(null);
  const [target, setTarget] = useState(false);

  const productMap = useMemo(
    () => new Map(products.status === 'ready' ? products.rows.map((p) => [p.id, p]) : []),
    [products],
  );
  const selectable = useMemo(
    () => (products.status === 'ready' ? selectableProducts(products.rows) : []),
    [products],
  );
  const addable = useMemo(() => {
    const used = new Set(lines.map((line) => line.productId));
    return selectable.filter((product) => !used.has(product.id));
  }, [selectable, lines]);

  const vehicle = vehicles.find((entry) => entry.id === vehicleId) ?? null;
  const repId = useWatch({ control, name: 'repId' });
  const reps = useMemo(
    () => names.reps.filter((rep) => rep.distributorId === distributorId),
    [names.reps, distributorId],
  );
  const repName = names.repNames.get(repId) ?? '';

  const warehouse = useMemo(
    () => (balances.status === 'ready' ? locationStock(balances.rows, `dist_${distributorId}`) : new Map<string, number>()),
    [balances, distributorId],
  );
  const onVehicle = useMemo(
    () => (balances.status === 'ready' && vehicleId !== '' ? locationStock(balances.rows, vehicleId) : new Map<string, number>()),
    [balances, vehicleId],
  );
  const stockKnown = balances.status === 'ready';
  const checks = useMemo(
    () => (stockKnown ? checkLines(lines, warehouse, onVehicle) : []),
    [stockKnown, lines, warehouse, onVehicle],
  );
  const checkByProduct = useMemo(
    () => new Map(checks.map((check) => [check.productId, check])),
    [checks],
  );
  const allowNegative = names.company?.settings.allowNegativeStock === true;
  const shortage = hasShortage(checks);
  const blockedToPost = shortage && !allowNegative;

  const total = linesValue(buildLines(lines, productMap));

  const applyLines = (next: readonly QtyLine[]) => {
    const kept = capLines(next.filter((line) => productMap.has(line.productId)));
    replace(kept.map((line) => ({ productId: line.productId, qty: line.qty })));
  };
  /** Replaces the lines, asking first when there are lines to lose. */
  const withReplace = (action: () => void) => {
    if (lines.length === 0) action();
    else setReplacing(() => action);
  };

  const onCopyLast = () => {
    if (history.status !== 'ready' || vehicleId === '') return;
    const last = copyLastLoading(history.rows, vehicleId, loading?.id ?? null);
    if (last === null) {
      toast.show(t('loading.helper.noLast'), { tone: 'error' });
      return;
    }
    withReplace(() => applyLines(last));
  };

  const onFillYesterday = async () => {
    if (vehicleId === '') return;
    setBusy('fill');
    try {
      const sales = await fetchVehicleSales({
        companyId: session.companyId,
        distributorId,
        vehicleId,
        date: previousDay(date),
      });
      const sold = fillFromSales(sales, vehicleId);
      if (sold.length === 0) toast.show(t('loading.helper.noSales'), { tone: 'error' });
      else withReplace(() => applyLines(sold));
    } catch {
      toast.show(t('loading.helper.salesError'), { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const save = async (values: LoadingFormValues): Promise<string> =>
    saveLoadingDraft({
      companyId: session.companyId,
      actor: {
        uid: session.user.uid,
        email: session.user.email,
        displayName: session.user.displayName,
        role: session.role,
      },
      id: loading?.id ?? null,
      input: {
        distributorId,
        date: values.date,
        vehicleId: values.vehicleId,
        repId: values.repId,
        lines: buildLines(values.lines, productMap),
        note: values.note,
      },
    });

  const onSaveDraft = handleSubmit(async (values) => {
    setBusy('draft');
    try {
      const savedId = await save(values);
      toast.show(t('loading.draftSaved'), { tone: 'success' });
      navigate(`/loading/${savedId}`);
    } catch {
      toast.show(t('loading.saveError'), { tone: 'error' });
      setBusy(null);
    }
  });

  const onAskPost = handleSubmit((values) => {
    // Posting hands the stock to a rep, so one must be named when there is a choice.
    if (values.repId === '' && reps.length > 0) {
      setError('repId', { message: 'loading.error.rep' });
      return;
    }
    setPending(values);
  });

  const confirmPost = async () => {
    if (!pending) return;
    setBusy('post');
    let savedId: string;
    try {
      savedId = await save(pending);
    } catch {
      toast.show(t('loading.saveError'), { tone: 'error' });
      setBusy(null);
      setPending(null);
      return;
    }
    try {
      const result = await postLoading(savedId);
      if (result.short.length > 0) {
        navigate(`/loading/${savedId}`, { state: { short: result.short } });
        return;
      }
      toast.show(t('loading.posted', { number: result.loadingNo }), { tone: 'success' });
    } catch (error) {
      // The draft is saved; the person can fix the problem on its page and post again.
      toast.show(loadingErrorMessage(error), { tone: 'error', durationMs: 8000 });
    }
    navigate(`/loading/${savedId}`);
  };

  const close = () => {
    if (isDirty && busy === null) setDiscard(true);
    else navigate(loading ? `/loading/${loading.id}` : '/loading');
  };

  if (!canWrite || distributorId === '') return <Navigate to="/loading" replace />;
  if (products.status === 'loading' || names.loading) return <Busy />;
  if (products.status === 'error') return <Failure message={products.message} />;
  if (names.error) return <Failure message={names.error} />;

  const helpersOff = vehicleId === '' || busy !== null;

  return (
    <>
      <PageHeader
        title={t(loading ? 'loading.edit.title' : 'loading.create.title')}
        description={t('loading.create.description')}
      />
      <form noValidate className="flex max-w-5xl flex-col gap-4" onSubmit={onSaveDraft}>
        <Card title={t('loading.section.details')}>
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField label={t('loading.field.date')} error={fieldError(errors.date)} required>
              <Input type="date" {...register('date')} />
            </FormField>
            <FormField label={t('loading.field.vehicle')} error={fieldError(errors.vehicleId)} required>
              <Select
                placeholder={t('loading.field.vehiclePlaceholder')}
                options={vehicles.map((entry) => ({ value: entry.id, label: entry.registrationNo }))}
                {...register('vehicleId', {
                  onChange: (event: { target: { value: string } }) => {
                    // The vehicle's last rep is filled in; change it when someone else takes it.
                    const last = vehicles.find((entry) => entry.id === event.target.value)?.repId;
                    setValue('repId', last ?? '', { shouldDirty: true });
                  },
                })}
              />
            </FormField>
            <FormField label={t('loading.field.rep')} error={fieldError(errors.repId)} required>
              <Select
                placeholder={t('loading.field.repPlaceholder')}
                options={reps.map((rep) => ({ value: rep.uid, label: rep.name }))}
                {...register('repId')}
              />
            </FormField>
          </div>
        </Card>

        <Card title={t('loading.section.items')}>
          <div className="mb-4 flex flex-wrap gap-2">
            <Button variant="secondary" disabled={helpersOff} onClick={onCopyLast}>
              {t('loading.helper.copyLast')}
            </Button>
            <Button variant="secondary" disabled={helpersOff} onClick={() => setTarget(true)}>
              {t('loading.helper.target')}
            </Button>
            <Button
              variant="secondary"
              disabled={helpersOff}
              loading={busy === 'fill'}
              onClick={() => void onFillYesterday()}
            >
              {t('loading.helper.yesterday')}
            </Button>
          </div>
          <LoadingLinesEditor
            control={control}
            lines={fields.map((field, index) => ({
              id: field.id,
              productId: lines[index]?.productId ?? field.productId,
              qty: lines[index]?.qty ?? field.qty,
            }))}
            errors={errors}
            products={productMap}
            addable={addable}
            checks={checkByProduct}
            warnOnly={allowNegative}
            onAdd={(productId) => {
              const product = productMap.get(productId);
              append({ productId, qty: product?.packSize ?? 1 });
            }}
            onRemove={remove}
          />
          {shortage && (
            <p
              role="alert"
              className={`mt-4 text-sm ${allowNegative ? 'text-amber-700' : 'text-red-600'}`}
            >
              {t(allowNegative ? 'loading.stock.warnNegative' : 'loading.stock.blocked')}
            </p>
          )}
          <dl className="mt-4 flex flex-wrap justify-end gap-x-8 gap-y-1 border-t border-neutral-100 pt-4 text-sm">
            <div className="flex gap-2">
              <dt className="text-neutral-500">{t('loading.summary.lines')}</dt>
              <dd className="font-medium tabular-nums">{lines.length}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-neutral-500">{t('loading.summary.value')}</dt>
              <dd className="font-semibold tabular-nums">{formatLkr(total)}</dd>
            </div>
          </dl>
        </Card>

        <Card title={t('loading.section.note')}>
          <FormField label={t('loading.field.note')} error={fieldError(errors.note)}>
            <Textarea rows={3} maxLength={500} {...register('note')} />
          </FormField>
        </Card>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="ghost" onClick={close} disabled={busy === 'draft' || busy === 'post'}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="secondary"
            type="submit"
            loading={busy === 'draft'}
            disabled={busy !== null}
          >
            {t('loading.action.saveDraft')}
          </Button>
          <Button
            onClick={() => void onAskPost()}
            loading={busy === 'post'}
            disabled={busy !== null || blockedToPost}
          >
            {t('loading.action.saveAndPost')}
          </Button>
        </div>
      </form>

      <LoadTargetModal
        open={target}
        onClose={() => setTarget(false)}
        products={productMap}
        selectable={selectable}
        onVehicle={onVehicle}
        onApply={(next) => withReplace(() => applyLines(next))}
      />
      <ConfirmDialog
        open={pending !== null}
        title={t('loading.confirmPost.title')}
        message={t('loading.confirmPost.body', {
          count: pending?.lines.length ?? 0,
          vehicle: vehicle?.registrationNo ?? '',
          rep: repName || t('loading.field.noRep'),
        })}
        confirmLabel={t('loading.action.post')}
        loading={busy === 'post'}
        onConfirm={() => void confirmPost()}
        onCancel={() => setPending(null)}
      />
      <ConfirmDialog
        open={replacing !== null}
        title={t('loading.replace.title')}
        message={t('loading.replace.body')}
        confirmLabel={t('loading.replace.confirm')}
        destructive
        onConfirm={() => {
          replacing?.();
          setReplacing(null);
        }}
        onCancel={() => setReplacing(null)}
      />
      <ConfirmDialog
        open={discard}
        title={t('loading.discardChanges.title')}
        message={t('loading.discardChanges.body')}
        confirmLabel={t('loading.discardChanges.confirm')}
        destructive
        onConfirm={() => navigate(loading ? `/loading/${loading.id}` : '/loading')}
        onCancel={() => setDiscard(false)}
      />
    </>
  );
}
