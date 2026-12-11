import { useId, useMemo, useState } from 'react';
import { advanceOrder, orderErrorMessage } from '../../data/orderApi';
import { useAvailability } from '../../data/useAvailability';
import { useStoreList } from '../../data/useStores';
import { t } from '../../lib/i18n';
import { MAX_REASON_LENGTH, acceptShortages, type Order } from '../../lib/orders';
import { formatQuantity } from '../../lib/units';
import { Badge, Button, FormField, Modal, QuantityInput, Select, Textarea } from '../../ui';
import { useReadySession } from '../../app/session-context';

type Props = {
  open: boolean;
  order: Order;
  onClose: () => void;
  onDone: () => void;
};

/** Mounted only while open, so every opening starts from the quantities ordered. */
export function AcceptOrderModal(props: Props) {
  return props.open ? <AcceptForm {...props} /> : null;
}

function AcceptForm({ order, onClose, onDone }: Props) {
  const { companyId } = useReadySession();
  const formId = useId();
  const stores = useStoreList(companyId);
  const [storeChoice, setStoreChoice] = useState('');
  const [qty, setQty] = useState<ReadonlyMap<string, number>>(
    () => new Map(order.items.map((item) => [item.productId, item.qtyOrdered])),
  );
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeStores = useMemo(
    () => (stores.status === 'ready' ? stores.rows.filter((store) => store.active) : []),
    [stores],
  );
  const storeId =
    storeChoice || (activeStores.find((s) => s.isDefault) ?? activeStores[0])?.id || '';
  const availability = useAvailability(companyId, storeId, true);

  const lines = order.items.map((item) => ({
    productId: item.productId,
    qty: qty.get(item.productId) ?? 0,
  }));
  const shortages = acceptShortages(lines, availability.byProduct);
  const shortIds = new Set(shortages.map((line) => line.productId));
  const overOrdered = order.items.some((item) => (qty.get(item.productId) ?? 0) > item.qtyOrdered);
  const reduced = order.items.some((item) => (qty.get(item.productId) ?? 0) < item.qtyOrdered);
  const nothing = lines.every((line) => line.qty === 0);

  const submit = async () => {
    setError(null);
    if (storeId === '') return setError(t('orders.accept.error.store'));
    if (overOrdered) return setError(t('orders.accept.error.over'));
    if (nothing) return setError(t('orders.accept.error.nothing'));
    if (reduced && reason.trim() === '') return setError(t('orders.error.reasonRequired'));
    setBusy(true);
    try {
      await advanceOrder({
        action: 'accept',
        orderId: order.id,
        storeId,
        reason: reason.trim(),
        lines: lines.map((line) => ({ productId: line.productId, qtyAccepted: line.qty })),
      });
      onDone();
    } catch (caught) {
      setError(orderErrorMessage(caught));
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={busy ? () => undefined : onClose}
      title={t('orders.accept.title', { number: order.orderNo })}
      description={t('orders.accept.description')}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={busy}>
            {t('orders.accept.confirm')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        className="flex flex-col gap-4"
      >
        <FormField label={t('orders.accept.store')} hint={t('orders.accept.storeHint')} required>
          <Select
            value={storeId}
            onChange={(event) => setStoreChoice(event.target.value)}
            options={activeStores.map((store) => ({ value: store.id, label: store.name }))}
            placeholder={t('orders.accept.chooseStore')}
          />
        </FormField>

        <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200">
          {order.items.map((item) => {
            const stock = availability.byProduct.get(item.productId);
            const short = shortIds.has(item.productId);
            return (
              <li
                key={item.productId}
                className="grid items-start gap-3 p-3 md:grid-cols-[minmax(0,1fr)_14rem_12rem]"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-neutral-900">{item.name}</p>
                  <p className="text-sm text-neutral-500">
                    {item.code} · {t('orders.accept.ordered')}{' '}
                    {formatQuantity(item.qtyOrdered, item.packSize, item.baseUnit)}
                  </p>
                </div>
                <QuantityInput
                  value={qty.get(item.productId) ?? 0}
                  onChange={(next) =>
                    setQty((current) => new Map(current).set(item.productId, next))
                  }
                  packSize={item.packSize}
                  unit={item.baseUnit}
                />
                <div className="text-sm">
                  {availability.loading ? (
                    <p className="text-neutral-400">{t('common.loading')}</p>
                  ) : (
                    <>
                      <p className="text-neutral-500">
                        {t('orders.accept.available', {
                          available: formatQuantity(
                            Math.max(0, stock?.available ?? 0),
                            item.packSize,
                            item.baseUnit,
                          ),
                          onHand: formatQuantity(
                            Math.max(0, stock?.onHand ?? 0),
                            item.packSize,
                            item.baseUnit,
                          ),
                        })}
                      </p>
                      {short && <Badge tone="warning">{t('orders.accept.short')}</Badge>}
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>

        {availability.error && (
          <p role="alert" className="text-sm text-red-600">
            {availability.error}
          </p>
        )}

        <FormField
          label={t('orders.accept.reason')}
          hint={t('orders.accept.reasonHint')}
          required={reduced}
        >
          <Textarea
            rows={2}
            maxLength={MAX_REASON_LENGTH}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </FormField>

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
