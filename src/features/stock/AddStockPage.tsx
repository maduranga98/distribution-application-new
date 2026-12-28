import { useMemo, useState } from 'react';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { SELF_DISTRIBUTOR_ID } from '../../data/constants';
import { postReceivedStock } from '../../data/stockWrite';
import { useProducts } from '../../data/useProducts';
import { useStockBalances } from '../../data/useStock';
import { useStoreList } from '../../data/useStores';
import { t, type MessageKey } from '../../lib/i18n';
import type { Product } from '../../lib/products';
import { distributorOfLocation } from '../../lib/stock';
import { distributorLocation, storeLocation } from '../../lib/stockLocations';
import { selectableProducts } from '../../lib/stockProducts';
import { MAX_RECEIVE_LINES, toReceiveMovements } from '../../lib/stockReceive';
import type { ReceiveStockValues } from '../../lib/stockReceive';
import type { Store } from '../../lib/stores';
import { formatQuantity } from '../../lib/units';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  FormField,
  IconButton,
  Input,
  PageHeader,
  QuantityInput,
  Select,
  Spinner,
  useToast,
} from '../../ui';
import { CloseIcon } from '../../ui/icons';
import { ProductSelect } from './ProductSelect';
import { receiveResolver } from './receiveResolver';

type Place = { value: string; label: string };

const errorText = (message: string | undefined) => (message ? t(message as MessageKey) : undefined);

/** Loads the stores and products, then shows the form with its defaults filled in. */
export function AddStockPage() {
  const session = useReadySession();
  const stores = useStoreList(session.companyId);
  const products = useProducts(session.companyId);

  const header = (
    <>
      <Link
        to="/stock"
        className="mb-4 inline-block text-sm text-neutral-600 hover:text-neutral-900"
      >
        ← {t('stock.opening.back')}
      </Link>
      <PageHeader title={t('stock.add.title')} description={t('stock.add.description')} />
    </>
  );

  if (stores.status === 'loading' || products.status === 'loading') {
    return (
      <>
        {header}
        <Spinner size="lg" label={t('common.loading')} />
      </>
    );
  }
  if (stores.status === 'error' || products.status === 'error') {
    return (
      <>
        {header}
        <p role="alert" className="text-sm text-red-600">
          {t('stock.opening.loadError')}
        </p>
      </>
    );
  }
  const active = selectableProducts(products.rows);
  if (active.length === 0) {
    return (
      <>
        {header}
        <Card>
          <EmptyState
            title={t('stock.add.noProducts')}
            description={t('stock.add.noProductsBody')}
            action={
              <Link to="/products" className="text-sm font-medium text-accent-700 hover:underline">
                {t('stock.add.goToProducts')}
              </Link>
            }
          />
        </Card>
      </>
    );
  }
  return (
    <>
      {header}
      <AddStockForm stores={stores.rows} products={active} />
    </>
  );
}

function AddStockForm({
  stores,
  products,
}: {
  stores: readonly Store[];
  products: readonly Product[];
}) {
  const session = useReadySession();
  const toast = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const balances = useStockBalances(session.companyId, null);
  const [pending, setPending] = useState<ReceiveStockValues | null>(null);
  const [saving, setSaving] = useState(false);

  // In direct mode the company sells from its own stock, which vehicles are loaded from.
  const direct = session.company.mode === 'direct';
  const places = useMemo<Place[]>(() => {
    const own = direct
      ? [{ value: distributorLocation(SELF_DISTRIBUTOR_ID), label: t('stock.location.self') }]
      : [];
    return [
      ...own,
      ...stores
        .filter((store) => store.active)
        .map((store) => ({ value: storeLocation(store.id), label: store.name })),
    ];
  }, [direct, stores]);

  const byId = useMemo(() => new Map(products.map((item) => [item.id, item])), [products]);
  const initialProduct = params.get('product') ?? '';
  const defaultStore = stores.find((store) => store.active && store.isDefault);

  const form = useForm<ReceiveStockValues>({
    resolver: receiveResolver,
    defaultValues: {
      location: !direct && defaultStore ? storeLocation(defaultStore.id) : (places[0]?.value ?? ''),
      note: t('stock.add.defaultNote'),
      lines: byId.has(initialProduct) ? [{ productId: initialProduct, qty: 0 }] : [],
    },
  });
  const {
    control,
    register,
    formState: { errors },
  } = form;
  const { fields, append, remove } = useFieldArray({ control, name: 'lines' });
  const location = useWatch({ control, name: 'location' });

  const addable = useMemo(() => {
    const used = new Set(fields.map((field) => field.productId));
    return products.filter((item) => !used.has(item.id));
  }, [fields, products]);
  const onHand = useMemo(
    () =>
      new Map(
        balances.status === 'ready'
          ? balances.rows
              .filter((row) => row.location === location)
              .map((row) => [row.productId, row.qty])
          : [],
      ),
    [balances, location],
  );
  const placeName = places.find((place) => place.value === location)?.label ?? '';
  const linesError = errors.lines?.root?.message ?? errors.lines?.message;

  const save = async (values: ReceiveStockValues) => {
    setPending(null);
    setSaving(true);
    try {
      await postReceivedStock({
        companyId: session.companyId,
        actor: {
          uid: session.user.uid,
          email: session.user.email,
          displayName: session.user.displayName,
          role: session.role,
        },
        movements: toReceiveMovements(values),
        distributorId: distributorOfLocation(values.location, ''),
      });
      toast.show(t('stock.add.done'), { tone: 'success' });
      navigate(`/stock?location=${encodeURIComponent(values.location)}`);
    } catch {
      toast.show(t('stock.add.error'), { tone: 'error' });
      setSaving(false);
    }
  };

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit(setPending)}
      className="flex max-w-3xl flex-col gap-6"
    >
      <Card>
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField
            label={t('stock.add.into')}
            error={errorText(errors.location?.message)}
            required
          >
            <Select
              {...register('location')}
              options={places}
              placeholder={t('stock.adjust.chooseLocation')}
            />
          </FormField>
          <FormField
            label={t('stock.add.note')}
            hint={t('stock.add.noteHint')}
            error={errorText(errors.note?.message)}
            required
          >
            <Input maxLength={300} {...register('note')} />
          </FormField>
        </div>
      </Card>

      <Card title={t('stock.add.products')}>
        <div className="flex flex-col gap-4">
          {fields.length < MAX_RECEIVE_LINES && (
            <ProductSelect
              products={addable}
              value=""
              onChange={(productId) => {
                if (productId !== '') append({ productId, qty: 0 }, { shouldFocus: false });
              }}
              placeholder={t('stock.add.choose')}
              invalid={Boolean(linesError)}
            />
          )}
          {linesError && (
            <p role="alert" className="text-sm text-red-600">
              {errorText(linesError)}
            </p>
          )}
          {fields.length === 0 ? (
            <p className="rounded-lg border border-dashed border-neutral-300 px-4 py-8 text-center text-sm text-neutral-500">
              {t('stock.add.empty')}
            </p>
          ) : (
            <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200">
              {fields.map((field, index) => {
                const product = byId.get(field.productId);
                const packSize = product?.packSize ?? 1;
                const unit = product?.baseUnit ?? 'pcs';
                return (
                  <li
                    key={field.id}
                    className="grid grid-cols-[minmax(0,1fr)_2.5rem] items-start gap-3 p-4 md:grid-cols-[minmax(0,1fr)_17rem_2.5rem]"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-neutral-900">{product?.name}</p>
                      <p className="text-sm text-neutral-500">
                        {product?.code}
                        {balances.status === 'ready' &&
                          ` · ${t('stock.add.onHand', {
                            qty: formatQuantity(onHand.get(field.productId) ?? 0, packSize, unit),
                          })}`}
                      </p>
                    </div>
                    <div className="col-span-2 row-start-2 md:col-span-1 md:row-start-auto">
                      <FormField
                        label={t('stock.add.quantity')}
                        error={errorText(errors.lines?.[index]?.qty?.message)}
                      >
                        <Controller
                          control={control}
                          name={`lines.${index}.qty`}
                          render={({ field: quantity }) => (
                            <QuantityInput
                              value={quantity.value}
                              onChange={quantity.onChange}
                              packSize={packSize}
                              unit={unit}
                            />
                          )}
                        />
                      </FormField>
                    </div>
                    <div className="col-start-2 row-start-1 md:col-start-auto md:row-start-auto">
                      <IconButton
                        label={t('stock.add.remove', { name: product?.name ?? '' })}
                        icon={<CloseIcon />}
                        onClick={() => remove(index)}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Card>

      <div className="flex justify-end">
        <Button type="submit" loading={saving}>
          {t('stock.add.save')}
        </Button>
      </div>

      <ConfirmDialog
        open={pending !== null}
        title={t('stock.add.confirmTitle', { count: pending?.lines.length ?? 0 })}
        message={t('stock.add.confirmBody', { place: placeName })}
        confirmLabel={t('stock.add.save')}
        onConfirm={() => {
          if (pending) void save(pending);
        }}
        onCancel={() => setPending(null)}
      />
    </form>
  );
}
