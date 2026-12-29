import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { closePurchaseOrder } from '../../data/purchasingApi';
import { useProducts } from '../../data/useProducts';
import { usePurchaseOrders } from '../../data/usePurchasing';
import { useStoreList } from '../../data/useStores';
import { formatDate } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { formatLkr } from '../../lib/money';
import { isEditableOrder, isOpenOrder, lineAmount } from '../../lib/purchasing';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  PageHeader,
  Spinner,
  useToast,
} from '../../ui';
import { formatLineQty, lineUnitLabel } from './quantity';
import { ReceiptsTable } from './ReceiptsTable';
import { ReceiveModal } from './ReceiveModal';
import { ORDER_TONES } from './status';
import { useSupplierBills } from './useSupplierBills';

export function PurchaseOrderPage() {
  const { id = '' } = useParams();
  const session = useReadySession();
  const toast = useToast();
  const canOrder = useCan('purchase.order');
  const canReceive = useCan('purchase.receive');
  const orders = usePurchaseOrders(session.companyId);
  const stores = useStoreList(session.companyId);
  const products = useProducts(session.companyId);
  const { bills, money, loading, error } = useSupplierBills();
  const [receiving, setReceiving] = useState(false);
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState(false);

  const back = (
    <Link
      to="/purchasing"
      className="mb-4 inline-block text-sm text-neutral-600 hover:text-neutral-900"
    >
      ← {t('purchasing.back')}
    </Link>
  );

  if (orders.status === 'loading') {
    return (
      <>
        {back}
        <Spinner size="lg" label={t('common.loading')} />
      </>
    );
  }
  const order = orders.status === 'ready' ? orders.rows.find((row) => row.id === id) : undefined;
  if (!order) {
    return (
      <>
        {back}
        <Card>
          <EmptyState
            title={t(
              orders.status === 'error' ? 'purchasing.loadError' : 'purchasing.order.notFound',
            )}
            description={orders.status === 'error' ? orders.message : undefined}
          />
        </Card>
      </>
    );
  }

  const open = isOpenOrder(order);
  const partial = order.status === 'partial';
  const closeLabel = t(partial ? 'purchasing.order.close' : 'purchasing.order.cancel');

  const close = async () => {
    setBusy(true);
    try {
      await closePurchaseOrder(order.id);
      setClosing(false);
    } catch {
      toast.show(t('purchasing.error.save'), { tone: 'error' });
    }
    setBusy(false);
  };

  return (
    <>
      {back}
      <PageHeader
        title={order.poNo}
        description={t('purchasing.order.summary', {
          supplier: order.supplierName,
          date: formatDate(order.date),
        })}
        actions={
          <>
            <Badge tone={ORDER_TONES[order.status]}>{t(`purchasing.status.${order.status}`)}</Badge>
            {canOrder && open && (
              <Button variant="ghost" onClick={() => setClosing(true)}>
                {closeLabel}
              </Button>
            )}
            {canOrder && isEditableOrder(order) && (
              <Link
                to={`/purchasing/orders/${order.id}/edit`}
                className="inline-flex h-10 items-center rounded-lg border border-neutral-300 bg-white px-4 text-sm font-medium hover:bg-neutral-50"
              >
                {t('purchasing.order.edit')}
              </Link>
            )}
            {canReceive && open && (
              <Button onClick={() => setReceiving(true)}>{t('purchasing.order.receive')}</Button>
            )}
          </>
        }
      />
      <Card title={t('purchasing.order.items')} flush>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-xs uppercase tracking-wide text-neutral-500">
              <tr>
                <th scope="col" className="px-4 py-2.5 text-left font-medium">
                  {t('purchasing.col.item')}
                </th>
                {(['ordered', 'received', 'price', 'amount'] as const).map((key) => (
                  <th key={key} scope="col" className="px-4 py-2.5 text-right font-medium">
                    {t(`purchasing.col.${key}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 tabular-nums">
              {order.lines.map((line) => (
                <tr key={`${line.kind}_${line.itemId}`}>
                  <th scope="row" className="px-4 py-3 text-left font-normal">
                    {line.name}
                  </th>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {formatLineQty(line.kind, line.qty, line.unit)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {formatLineQty(line.kind, line.receivedQty, line.unit)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {formatLkr(line.unitPrice)} / {lineUnitLabel(line.kind, line.unit)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {formatLkr(lineAmount(line.kind, line.qty, line.unitPrice, line.unit))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-neutral-100 px-4 py-3 text-right text-sm font-semibold">
          {t('purchasing.order.total', { total: formatLkr(order.total) })}
        </p>
      </Card>
      {order.note && <p className="mt-3 text-sm text-neutral-600">{order.note}</p>}

      <h2 className="mb-3 mt-8 text-sm font-semibold">{t('purchasing.order.receipts')}</h2>
      <ReceiptsTable
        bills={bills.filter((bill) => bill.orderId === order.id)}
        money={money}
        loading={loading}
        error={error}
      />

      {receiving && stores.status === 'ready' && (
        <ReceiveModal
          order={order}
          stores={stores.rows}
          packSizes={
            new Map(
              products.status === 'ready'
                ? products.rows.map((item) => [item.id, item.packSize])
                : [],
            )
          }
          onClose={() => setReceiving(false)}
        />
      )}
      <ConfirmDialog
        open={closing}
        title={closeLabel}
        message={t(partial ? 'purchasing.order.closeBody' : 'purchasing.order.cancelBody')}
        confirmLabel={closeLabel}
        destructive
        loading={busy}
        onConfirm={() => void close()}
        onCancel={() => setClosing(false)}
      />
    </>
  );
}
