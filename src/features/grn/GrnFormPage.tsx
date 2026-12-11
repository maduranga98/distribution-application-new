import { useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useReadySession, type ReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { grnErrorMessage, sendGrn } from '../../data/grnApi';
import { saveGrnDraft } from '../../data/grnWrite';
import { useGrn } from '../../data/useGrns';
import { useProducts } from '../../data/useProducts';
import { useStockBalances } from '../../data/useStock';
import { useStoreList } from '../../data/useStores';
import { SELF_DISTRIBUTOR_ID } from '../../data/constants';
import {
  buildItems,
  checkStock,
  emptyGrnValues,
  grnActions,
  grnFormSchema,
  hasStockShortage,
  sentTotals,
  storeStock,
  toFormValues,
  type Grn,
  type GrnFormValues,
} from '../../lib/grn';
import { t } from '../../lib/i18n';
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
import { GrnLinesEditor } from './GrnLinesEditor';
import { useGrnNames } from './useGrnNames';

/** Create a GRN (/grn/new) or edit a draft (/grn/:id/edit). */
export function GrnFormPage() {
  const { id = null } = useParams();
  const session = useReadySession();
  const grn = useGrn(session.companyId, id);

  if (id === null) return <GrnForm key="new" session={session} grn={null} />;
  if (grn.status === 'loading') return <Loading />;
  if (grn.status === 'error') return <Failure message={grn.message} />;
  if (grn.status === 'missing') return <Failure message={t('grn.notFound')} />;
  if (grn.value.status !== 'draft') return <Navigate to={`/grn/${id}`} replace />;
  return <GrnForm key={id} session={session} grn={grn.value} />;
}

function Loading() {
  return (
    <div className="flex justify-center py-24">
      <Spinner />
    </div>
  );
}

function Failure({ message }: { message: string }) {
  return (
    <Card>
      <EmptyState title={t('grn.loadError')} description={message} />
    </Card>
  );
}

type FormProps = { session: ReadySession; grn: Grn | null };

function GrnForm({ session, grn }: FormProps) {
  const navigate = useNavigate();
  const toast = useToast();
  const canCreate = useCan('grn.create');
  const direct = session.company.mode === 'direct';
  const isDistributor = session.role === 'distributor';
  const names = useGrnNames();
  const products = useProducts(session.companyId);
  const stores = useStoreList(session.companyId);
  // A distributor cannot read store balances, so the live check is for company staff.
  const balances = useStockBalances(isDistributor ? null : session.companyId, null);

  const activeStores = useMemo(
    () =>
      stores.status === 'ready'
        ? stores.rows.filter((store) => store.active).sort((a, b) => a.name.localeCompare(b.name))
        : [],
    [stores],
  );
  const defaultStoreId =
    (activeStores.find((store) => store.isDefault) ?? activeStores[0])?.id ?? '';

  const initial = useMemo<GrnFormValues>(() => {
    if (grn) return toFormValues(grn);
    return {
      ...emptyGrnValues(direct ? SELF_DISTRIBUTOR_ID : ''),
      fromStoreId: activeStores.length === 1 ? defaultStoreId : '',
    };
  }, [grn, direct, activeStores.length, defaultStoreId]);

  const form = useForm<GrnFormValues>({
    resolver: zodResolver(grnFormSchema),
    defaultValues: initial,
    mode: 'onTouched',
  });
  const {
    control,
    register,
    handleSubmit,
    formState: { errors, isDirty },
  } = form;
  const { fields, append, remove } = useFieldArray({ control, name: 'lines' });
  const lines = useWatch({ control, name: 'lines' });
  const storeId = useWatch({ control, name: 'fromStoreId' });
  const distributorId = useWatch({ control, name: 'distributorId' });

  const [busy, setBusy] = useState<'draft' | 'send' | null>(null);
  const [pending, setPending] = useState<GrnFormValues | null>(null);
  const [discard, setDiscard] = useState(false);

  const productMap = useMemo(
    () => new Map(products.status === 'ready' ? products.rows.map((p) => [p.id, p]) : []),
    [products],
  );
  const addable = useMemo(() => {
    if (products.status !== 'ready') return [];
    const used = new Set(lines.map((line) => line.productId));
    return selectableProducts(products.rows).filter((product) => !used.has(product.id));
  }, [products, lines]);

  const stockKnown = !isDistributor && balances.status === 'ready';
  const stockChecks = useMemo(() => {
    if (!stockKnown || balances.status !== 'ready' || storeId === '') return [];
    return checkStock(lines, storeStock(balances.rows, storeId));
  }, [stockKnown, balances, lines, storeId]);
  const stockByProduct = useMemo(
    () => new Map(stockChecks.map((check) => [check.productId, check])),
    [stockChecks],
  );
  const allowNegative = names.company?.settings.allowNegativeStock === true;
  const shortage = hasStockShortage(stockChecks);
  const blocked = shortage && !allowNegative;

  const totals = sentTotals(buildItems(lines, productMap));
  const storeName = activeStores.find((store) => store.id === storeId)?.name ?? '';
  const distributorName = names.distributors.get(distributorId) ?? '';

  const flags = grn ? grnActions(grn, session.role, direct) : null;
  const allowed = canCreate && (grn ? flags?.canEdit === true : !isDistributor || direct);

  const save = async (values: GrnFormValues): Promise<string> =>
    saveGrnDraft({
      companyId: session.companyId,
      actor: {
        uid: session.user.uid,
        email: session.user.email,
        displayName: session.user.displayName,
        role: session.role,
      },
      id: grn?.id ?? null,
      values,
      items: buildItems(values.lines, productMap),
    });

  const onSaveDraft = handleSubmit(async (values) => {
    setBusy('draft');
    try {
      const savedId = await save(values);
      toast.show(t('grn.draftSaved'), { tone: 'success' });
      navigate(`/grn/${savedId}`);
    } catch {
      toast.show(t('grn.saveError'), { tone: 'error' });
      setBusy(null);
    }
  });

  const onAskSend = handleSubmit((values) => setPending(values));

  const confirmSend = async () => {
    if (!pending) return;
    setBusy('send');
    let savedId: string;
    try {
      savedId = await save(pending);
    } catch {
      toast.show(t('grn.saveError'), { tone: 'error' });
      setBusy(null);
      setPending(null);
      return;
    }
    try {
      const result = await sendGrn(savedId);
      toast.show(t('grn.sent', { number: result.grnNo }), { tone: 'success' });
    } catch (error) {
      // The draft is saved; the person can fix the problem on its page and send again.
      toast.show(grnErrorMessage(error), { tone: 'error', durationMs: 8000 });
    }
    navigate(`/grn/${savedId}`);
  };

  const close = () => {
    if (isDirty && busy === null) setDiscard(true);
    else navigate(grn ? `/grn/${grn.id}` : '/grn');
  };

  if (!allowed) return <Navigate to="/grn" replace />;
  if (products.status === 'loading' || stores.status === 'loading' || names.loading)
    return <Loading />;
  if (products.status === 'error') return <Failure message={products.message} />;
  if (stores.status === 'error') return <Failure message={stores.message} />;

  return (
    <>
      <PageHeader
        title={t(grn ? 'grn.edit.title' : 'grn.create.title')}
        description={t('grn.create.description')}
      />
      <form noValidate className="flex max-w-4xl flex-col gap-4" onSubmit={onSaveDraft}>
        <Card title={t('grn.section.delivery')}>
          <div className="grid gap-4 sm:grid-cols-2">
            {!direct && (
              <FormField
                label={t('grn.field.distributor')}
                error={fieldError(errors.distributorId)}
                required
              >
                <Select
                  placeholder={t('grn.field.distributorPlaceholder')}
                  options={names.distributorOptions}
                  {...register('distributorId')}
                />
              </FormField>
            )}
            <FormField label={t('grn.field.store')} error={fieldError(errors.fromStoreId)} required>
              <Select
                placeholder={t('grn.field.storePlaceholder')}
                options={activeStores.map((store) => ({ value: store.id, label: store.name }))}
                {...register('fromStoreId')}
              />
            </FormField>
            <FormField label={t('grn.field.vehicle')} error={fieldError(errors.vehicleNo)}>
              <Input maxLength={40} autoComplete="off" {...register('vehicleNo')} />
            </FormField>
            <FormField label={t('grn.field.driver')} error={fieldError(errors.driverName)}>
              <Input maxLength={80} autoComplete="off" {...register('driverName')} />
            </FormField>
          </div>
        </Card>

        <Card title={t('grn.section.items')}>
          <GrnLinesEditor
            control={control}
            lines={fields.map((field, index) => ({
              id: field.id,
              productId: lines[index]?.productId ?? field.productId,
              qtySent: lines[index]?.qtySent ?? field.qtySent,
            }))}
            errors={errors}
            products={productMap}
            addable={addable}
            stock={stockByProduct}
            storeChosen={storeId !== '' && stockKnown}
            warnOnly={allowNegative}
            onAdd={(productId) => {
              const product = productMap.get(productId);
              append({ productId, qtySent: product?.packSize ?? 1 });
            }}
            onRemove={remove}
          />
          {shortage && (
            <p
              role="alert"
              className={`mt-4 text-sm ${allowNegative ? 'text-amber-700' : 'text-red-600'}`}
            >
              {t(allowNegative ? 'grn.stock.warnNegative' : 'grn.stock.blocked', {
                store: storeName,
              })}
            </p>
          )}
          <dl className="mt-4 flex flex-wrap justify-end gap-x-8 gap-y-1 border-t border-neutral-100 pt-4 text-sm">
            <div className="flex gap-2">
              <dt className="text-neutral-500">{t('grn.summary.lines')}</dt>
              <dd className="font-medium tabular-nums">{lines.length}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-neutral-500">{t('grn.summary.value')}</dt>
              <dd className="font-semibold tabular-nums">{formatLkr(totals.value)}</dd>
            </div>
          </dl>
        </Card>

        <Card title={t('grn.section.notes')}>
          <FormField label={t('grn.field.notes')} error={fieldError(errors.notes)}>
            <Textarea rows={3} maxLength={500} {...register('notes')} />
          </FormField>
        </Card>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="ghost" onClick={close} disabled={busy !== null}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="secondary"
            type="submit"
            loading={busy === 'draft'}
            disabled={busy !== null}
          >
            {t('grn.action.saveDraft')}
          </Button>
          <Button
            onClick={() => void onAskSend()}
            loading={busy === 'send'}
            disabled={busy !== null || blocked}
          >
            {t('grn.action.saveAndSend')}
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={pending !== null}
        title={t('grn.confirmSend.title')}
        message={t(direct ? 'grn.confirmSend.bodyDirect' : 'grn.confirmSend.body', {
          count: pending?.lines.length ?? 0,
          store: storeName,
          distributor: distributorName,
        })}
        confirmLabel={t('grn.action.send')}
        loading={busy === 'send'}
        onConfirm={() => void confirmSend()}
        onCancel={() => setPending(null)}
      />
      <ConfirmDialog
        open={discard}
        title={t('grn.discard.title')}
        message={t('grn.discard.body')}
        confirmLabel={t('grn.discard.confirm')}
        destructive
        onConfirm={() => navigate(grn ? `/grn/${grn.id}` : '/grn')}
        onCancel={() => setDiscard(false)}
      />
    </>
  );
}
