import { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useOnline } from '../../app/useOnline';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { orderErrorMessage, placeOrder } from '../../data/orderApi';
import { useOrderDraft } from '../../data/orderDraft';
import { useAvailability } from '../../data/useAvailability';
import { useDistributorPricing } from '../../data/useDistributorPricing';
import { useDistributors } from '../../data/useDistributors';
import { useProducts } from '../../data/useProducts';
import { useStoreList } from '../../data/useStores';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import {
  MAX_NOTES_LENGTH,
  draftProblems,
  isDraftEmpty,
  placePayload,
  type DraftProblem,
} from '../../lib/orders';
import type { Product } from '../../lib/products';
import { selectableProducts } from '../../lib/stockProducts';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  FormField,
  PageHeader,
  Select,
  Spinner,
  Textarea,
  useToast,
} from '../../ui';
import { OrderLinesEditor, type PricedLine } from './OrderLinesEditor';
import { OrderProductPicker } from './OrderProductPicker';

const PROBLEM_KEYS: Record<DraftProblem, Parameters<typeof t>[0]> = {
  noLines: 'orders.form.error.noLines',
  zeroQty: 'orders.form.error.zeroQty',
  tooMany: 'orders.form.error.tooMany',
  notesTooLong: 'orders.form.error.notesTooLong',
};

/** Create an order (/orders/new). A distributor orders for itself; staff choose the distributor. */
export function OrderFormPage() {
  const session = useReadySession();
  const canCreate = useCan('order.create');
  const isDistributor = session.role === 'distributor';
  const distributors = useDistributors(isDistributor ? null : session.companyId);
  const [chosen, setChosen] = useState('');

  if (!canCreate) {
    return <EmptyState title={t('page.forbidden.title')} description={t('page.forbidden.body')} />;
  }
  const distributorId = isDistributor ? (session.distributorId ?? '') : chosen;

  return (
    <>
      <PageHeader
        title={t('orders.form.title')}
        description={t('orders.form.description')}
        actions={
          <Link
            to="/orders"
            className="inline-flex h-10 items-center rounded-lg border border-neutral-300 bg-white px-4 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
          >
            {t('common.back')}
          </Link>
        }
      />
      {!isDistributor && (
        <Card className="mb-4">
          <div className="max-w-md">
            <FormField label={t('orders.form.distributor')} required>
              <Select
                value={chosen}
                onChange={(event) => setChosen(event.target.value)}
                placeholder={t('orders.form.chooseDistributor')}
                options={
                  distributors.status === 'ready'
                    ? distributors.distributors
                        .filter((item) => item.active && item.id !== 'self')
                        .map((item) => ({ value: item.id, label: `${item.code} · ${item.name}` }))
                    : []
                }
              />
            </FormField>
          </div>
        </Card>
      )}
      {distributorId === '' ? (
        <Card>
          <EmptyState
            title={t(isDistributor ? 'orders.noDistributor.title' : 'orders.form.pickDistributor')}
            description={isDistributor ? t('orders.noDistributor.body') : undefined}
          />
        </Card>
      ) : (
        <OrderForm key={distributorId} distributorId={distributorId} />
      )}
    </>
  );
}

function OrderForm({ distributorId }: { distributorId: string }) {
  const session = useReadySession();
  const navigate = useNavigate();
  const toast = useToast();
  const online = useOnline();
  const staff = session.role === 'owner' || session.role === 'manager';
  const api = useOrderDraft(session.companyId, session.user.uid, distributorId);
  const { draft } = api;

  const products = useProducts(session.companyId);
  const pricing = useDistributorPricing(session.companyId, distributorId);
  const stores = useStoreList(staff ? session.companyId : null);
  const [storeChoice, setStoreChoice] = useState('');
  const defaultStore =
    stores.status === 'ready'
      ? (stores.rows.find((store) => store.isDefault && store.active) ??
        stores.rows.find((store) => store.active))
      : undefined;
  const storeId = storeChoice || defaultStore?.id || '';
  const availability = useAvailability(session.companyId, storeId, staff);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showProblems, setShowProblems] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const productMap = useMemo(
    () =>
      new Map<string, Product>(
        products.status === 'ready' ? products.rows.map((p) => [p.id, p]) : [],
      ),
    [products],
  );
  const addable = useMemo(() => {
    if (products.status !== 'ready') return [];
    const taken = new Set(draft.lines.map((line) => line.productId));
    return selectableProducts(products.rows).filter((product) => !taken.has(product.id));
  }, [products, draft.lines]);

  const priced = useMemo<PricedLine[]>(
    () =>
      draft.lines.map((line) => {
        const product = productMap.get(line.productId);
        const price = product ? pricing.priceOf(product) : { unitPrice: 0, fromList: false };
        return { line, product, ...price };
      }),
    [draft.lines, productMap, pricing],
  );
  const subtotal = priced.reduce((sum, item) => sum + item.line.qty * item.unitPrice, 0);
  const priceOf = useCallback((product: Product) => pricing.priceOf(product).unitPrice, [pricing]);
  const problems = draftProblems(draft);

  const submit = async () => {
    setShowProblems(true);
    setError(null);
    if (problems.length > 0) return;
    setBusy(true);
    try {
      const result = await placeOrder(placePayload(draft, staff ? distributorId : null));
      api.clear();
      toast.show(t('orders.form.placed', { number: result.orderNo }), { tone: 'success' });
      navigate(`/orders/${result.orderId}`, { replace: true });
    } catch (caught) {
      setError(orderErrorMessage(caught));
      setBusy(false);
    }
  };

  const loading = products.status === 'loading' || pricing.loading;
  const failure = products.status === 'error' ? products.message : pricing.error;
  if (failure) {
    return (
      <Card>
        <EmptyState title={t('error.generic')} description={failure} />
      </Card>
    );
  }
  if (loading) {
    return (
      <Card>
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {!online && (
        <p
          role="status"
          className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          {t('orders.form.offline')}
        </p>
      )}
      {api.restored && (
        <p role="status" className="rounded-lg bg-neutral-100 px-4 py-3 text-sm text-neutral-700">
          {t('orders.form.restored')}
        </p>
      )}

      <Card title={t('orders.form.lines')}>
        <div className="flex flex-col gap-4">
          <div className="grid max-w-3xl gap-4 md:grid-cols-[minmax(0,1fr)_16rem]">
            <OrderProductPicker
              products={addable}
              priceOf={priceOf}
              availability={staff ? availability.byProduct : undefined}
              onPick={api.addLine}
              invalid={showProblems && problems.includes('noLines')}
            />
            {staff && (
              <FormField label={t('orders.form.checkStock')}>
                <Select
                  value={storeId}
                  onChange={(event) => setStoreChoice(event.target.value)}
                  options={
                    stores.status === 'ready'
                      ? stores.rows
                          .filter((store) => store.active)
                          .map((store) => ({ value: store.id, label: store.name }))
                      : []
                  }
                />
              </FormField>
            )}
          </div>
          {pricing.listName !== '' && (
            <p className="text-sm text-neutral-500">
              {t('orders.form.priceList', { name: pricing.listName })}
            </p>
          )}
          <OrderLinesEditor
            lines={priced}
            availability={staff ? availability.byProduct : undefined}
            onQty={api.setQty}
            onRemove={api.removeLine}
          />
          {showProblems && problems.length > 0 && (
            <ul role="alert" className="text-sm text-red-600">
              {problems.map((problem) => (
                <li key={problem}>{t(PROBLEM_KEYS[problem])}</li>
              ))}
            </ul>
          )}
          <div className="flex justify-end border-t border-neutral-100 pt-4 text-sm">
            <dl className="grid grid-cols-[auto_auto] gap-x-8 gap-y-1">
              <dt className="text-neutral-500">{t('orders.form.subtotal')}</dt>
              <dd className="text-right font-medium tabular-nums">{formatLkr(subtotal)}</dd>
              <dt className="col-span-2 text-neutral-500">{t('orders.form.vatNote')}</dt>
            </dl>
          </div>
        </div>
      </Card>

      <Card title={t('orders.form.notes')}>
        <FormField label={t('orders.form.notesLabel')} hint={t('orders.form.notesHint')}>
          <Textarea
            rows={3}
            maxLength={MAX_NOTES_LENGTH}
            value={draft.notes}
            onChange={(event) => api.setNotes(event.target.value)}
          />
        </FormField>
      </Card>

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-neutral-500">{t('orders.form.draftSaved')}</p>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            disabled={busy || isDraftEmpty(draft)}
            onClick={() => setConfirmDiscard(true)}
          >
            {t('orders.form.discard')}
          </Button>
          <Button loading={busy} disabled={!online} onClick={() => void submit()}>
            {t('orders.form.submit')}
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDiscard}
        title={t('orders.form.discardTitle')}
        message={t('orders.form.discardBody')}
        confirmLabel={t('orders.form.discard')}
        destructive
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={() => {
          api.discard();
          setConfirmDiscard(false);
        }}
      />
    </div>
  );
}
