import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { savePurchaseOrder } from '../../data/purchasingApi';
import { useMaterials } from '../../data/useMaterials';
import { useProducts } from '../../data/useProducts';
import { usePurchaseOrders, useSuppliers } from '../../data/usePurchasing';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import type { Material } from '../../lib/materials';
import { formatLkr } from '../../lib/money';
import type { Product } from '../../lib/products';
import {
  MAX_PURCHASE_LINES,
  isEditableOrder,
  lineAmount,
  type ItemKind,
  type PurchaseOrder,
  type Supplier,
} from '../../lib/purchasing';
import {
  Button,
  Card,
  Checkbox,
  EmptyState,
  FormField,
  IconButton,
  Input,
  MoneyInput,
  PageHeader,
  Select,
  Spinner,
  useToast,
} from '../../ui';
import { CloseIcon } from '../../ui/icons';
import { ProductSelect } from '../stock/ProductSelect';
import { LineQuantity } from './LineQuantity';
import { lineUnitLabel } from './quantity';

type Line = {
  kind: ItemKind;
  itemId: string;
  name: string;
  unit: string;
  packSize: number;
  qty: number;
  unitPrice: number | null;
};

/** Loads what the form needs, then shows it filled in: empty, or with the order being changed. */
export function PurchaseOrderFormPage() {
  const { id } = useParams();
  const session = useReadySession();
  const suppliers = useSuppliers(session.companyId);
  const materials = useMaterials(session.companyId);
  const products = useProducts(session.companyId);
  const orders = usePurchaseOrders(session.companyId);

  const header = (
    <>
      <Link
        to={id ? `/purchasing/orders/${id}` : '/purchasing'}
        className="mb-4 inline-block text-sm text-neutral-600 hover:text-neutral-900"
      >
        ← {t('purchasing.back')}
      </Link>
      <PageHeader title={t(id ? 'purchasing.order.editTitle' : 'purchasing.order.newTitle')} />
    </>
  );
  const states = [suppliers, materials, products, orders];
  if (states.some((state) => state.status === 'loading')) {
    return (
      <>
        {header}
        <Spinner size="lg" label={t('common.loading')} />
      </>
    );
  }
  if (
    suppliers.status !== 'ready' ||
    materials.status !== 'ready' ||
    products.status !== 'ready' ||
    orders.status !== 'ready'
  ) {
    return (
      <>
        {header}
        <p role="alert" className="text-sm text-red-600">
          {t('purchasing.loadError')}
        </p>
      </>
    );
  }
  const order = id ? orders.rows.find((row) => row.id === id) : undefined;
  if (id && (!order || !isEditableOrder(order))) {
    return (
      <>
        {header}
        <Card>
          <EmptyState title={t('purchasing.order.notFound')} />
        </Card>
      </>
    );
  }
  return (
    <>
      {header}
      <OrderForm
        order={order ?? null}
        suppliers={suppliers.rows}
        materials={materials.rows}
        products={products.rows}
      />
    </>
  );
}

function OrderForm({
  order,
  suppliers,
  materials,
  products,
}: {
  order: PurchaseOrder | null;
  suppliers: readonly Supplier[];
  materials: readonly Material[];
  products: readonly Product[];
}) {
  const session = useReadySession();
  const toast = useToast();
  const navigate = useNavigate();
  const [orderId] = useState(() => order?.id ?? crypto.randomUUID());
  const [supplierId, setSupplierId] = useState(order?.supplierId ?? '');
  const [date, setDate] = useState(order?.date ?? todayColombo());
  const [expectedDate, setExpectedDate] = useState(order?.expectedDate ?? '');
  const [addVat, setAddVat] = useState(order?.addVat ?? false);
  const [note, setNote] = useState(order?.note ?? '');
  const [lines, setLines] = useState<Line[]>(
    () =>
      order?.lines.map((line) => ({
        kind: line.kind,
        itemId: line.itemId,
        name: line.name,
        unit: line.unit,
        packSize: products.find((item) => item.id === line.itemId)?.packSize ?? 1,
        qty: line.qty,
        unitPrice: line.unitPrice,
      })) ?? [],
  );
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const used = new Set(lines.map((line) => line.itemId));
  const freeMaterials = materials.filter((item) => item.active && !used.has(item.id));
  const freeProducts = products.filter((item) => item.active && !used.has(item.id));
  const total = lines.reduce(
    (sum, line) => sum + lineAmount(line.kind, line.qty, line.unitPrice ?? 0, line.unit),
    0,
  );
  const full = lines.length >= MAX_PURCHASE_LINES;

  const addMaterial = (itemId: string) => {
    const item = materials.find((entry) => entry.id === itemId);
    if (!item) return;
    setLines((current) => [
      ...current,
      {
        kind: 'material',
        itemId,
        name: item.name,
        unit: item.unit,
        packSize: 1,
        qty: 0,
        unitPrice: item.cost,
      },
    ]);
  };
  const addProduct = (itemId: string) => {
    const item = products.find((entry) => entry.id === itemId);
    if (!item) return;
    setLines((current) => [
      ...current,
      {
        kind: 'product',
        itemId,
        name: item.name,
        unit: item.baseUnit,
        packSize: item.packSize,
        qty: 0,
        unitPrice: item.cost,
      },
    ]);
  };
  const change = (itemId: string, patch: Partial<Line>) =>
    setLines((current) =>
      current.map((line) => (line.itemId === itemId ? { ...line, ...patch } : line)),
    );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!supplierId) return setError(t('purchasing.error.supplier'));
    if (date === '') return setError(t('purchasing.error.required'));
    if (lines.length === 0) return setError(t('purchasing.error.lines'));
    if (lines.some((line) => line.qty < 1)) return setError(t('purchasing.error.quantity'));
    setError('');
    setSaving(true);
    try {
      await savePurchaseOrder({
        orderId,
        supplierId,
        date,
        expectedDate,
        addVat,
        note: note.trim(),
        lines: lines.map((line) => ({
          kind: line.kind,
          itemId: line.itemId,
          qty: line.qty,
          unitPrice: line.unitPrice ?? 0,
        })),
      });
      toast.show(t('purchasing.order.saved'), { tone: 'success' });
      navigate(`/purchasing/orders/${orderId}`);
    } catch (caught) {
      const refused = (caught as { code?: string }).code === 'functions/failed-precondition';
      setError(refused ? (caught as Error).message : t('purchasing.error.save'));
      setSaving(false);
    }
  };

  return (
    <form noValidate onSubmit={submit} className="flex max-w-4xl flex-col gap-6">
      <Card>
        <div className="grid gap-5 sm:grid-cols-3">
          <FormField label={t('purchasing.order.supplier')} required>
            <Select
              value={supplierId}
              onChange={(event) => setSupplierId(event.target.value)}
              placeholder={t('purchasing.order.chooseSupplier')}
              options={suppliers
                .filter((item) => item.active || item.id === supplierId)
                .map((item) => ({ value: item.id, label: item.name }))}
            />
          </FormField>
          <FormField label={t('purchasing.order.date')} required>
            <Input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </FormField>
          <FormField label={t('purchasing.order.expected')}>
            <Input
              type="date"
              value={expectedDate}
              onChange={(event) => setExpectedDate(event.target.value)}
            />
          </FormField>
        </div>
        {suppliers.length === 0 && (
          <Link
            to="/purchasing?tab=suppliers"
            className="mt-3 inline-block text-sm font-medium text-accent-700 hover:underline"
          >
            {t('purchasing.newSupplier')}
          </Link>
        )}
      </Card>

      <Card title={t('purchasing.order.items')}>
        <div className="flex flex-col gap-4">
          {!full && (
            <div className="grid items-start gap-5 sm:grid-cols-2">
              <FormField label={t('purchasing.order.addMaterial')}>
                <Select
                  value=""
                  onChange={(event) => addMaterial(event.target.value)}
                  placeholder={t('purchasing.order.choose')}
                  options={freeMaterials.map((item) => ({
                    value: item.id,
                    label: `${item.code} · ${item.name}`,
                  }))}
                />
              </FormField>
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-neutral-700">
                  {t('purchasing.order.addProduct')}
                </span>
                <ProductSelect products={freeProducts} value="" onChange={addProduct} />
              </div>
            </div>
          )}
          {lines.length === 0 ? (
            <p className="rounded-lg border border-dashed border-neutral-300 px-4 py-8 text-center text-sm text-neutral-500">
              {t('purchasing.order.empty')}
            </p>
          ) : (
            <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200">
              {lines.map((line) => {
                const unit = lineUnitLabel(line.kind, line.unit);
                return (
                  <li
                    key={line.itemId}
                    className="grid items-start gap-3 p-4 md:grid-cols-[minmax(0,1fr)_15rem_10rem_2.5rem]"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-neutral-900">{line.name}</p>
                      <p className="text-sm text-neutral-500">
                        {formatLkr(lineAmount(line.kind, line.qty, line.unitPrice ?? 0, line.unit))}
                      </p>
                    </div>
                    <FormField label={t('purchasing.order.quantity', { unit })}>
                      <LineQuantity
                        kind={line.kind}
                        unit={line.unit}
                        packSize={line.packSize}
                        value={line.qty}
                        onChange={(qty) => change(line.itemId, { qty })}
                      />
                    </FormField>
                    <FormField label={t('purchasing.order.price', { unit })}>
                      <MoneyInput
                        value={line.unitPrice}
                        onChange={(unitPrice) => change(line.itemId, { unitPrice })}
                      />
                    </FormField>
                    <IconButton
                      label={t('purchasing.order.remove', { name: line.name })}
                      icon={<CloseIcon />}
                      onClick={() => setLines((current) => current.filter((item) => item !== line))}
                    />
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-right text-sm font-semibold">
            {t('purchasing.order.total', { total: formatLkr(total) })}
          </p>
          <Checkbox
            label={t('purchasing.order.vat')}
            checked={addVat}
            onChange={(event) => setAddVat(event.target.checked)}
          />
          <FormField label={t('purchasing.order.note')}>
            <Input maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} />
          </FormField>
        </div>
      </Card>

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <div className="flex justify-end">
        <Button type="submit" loading={saving} disabled={session.role === 'store'}>
          {t('purchasing.order.save')}
        </Button>
      </div>
    </form>
  );
}
