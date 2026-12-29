import { useId, useState, type FormEvent } from 'react';
import { receivePurchase } from '../../data/purchasingApi';
import { todayColombo } from '../../lib/dates';
import { t } from '../../lib/i18n';
import { outstanding, type PurchaseOrder } from '../../lib/purchasing';
import type { Store } from '../../lib/stores';
import { Button, FormField, Input, Modal, Select, useToast } from '../../ui';
import { LineQuantity } from './LineQuantity';
import { formatLineQty, lineUnitLabel } from './quantity';

type Props = {
  order: PurchaseOrder;
  stores: readonly Store[];
  /** Units in one case, by product id. */
  packSizes: ReadonlyMap<string, number>;
  onClose: () => void;
};

/** Records what arrived, filled in with everything still to come. */
export function ReceiveModal({ order, stores, packSizes, onClose }: Props) {
  const toast = useToast();
  const formId = useId();
  // One id per opened form: pressing Save again after a lost reply receives nothing twice.
  const [requestId] = useState(() => crypto.randomUUID());
  const active = stores.filter((store) => store.active);
  const [storeId, setStoreId] = useState(
    (active.find((store) => store.isDefault) ?? active[0])?.id ?? '',
  );
  const [date, setDate] = useState(todayColombo);
  const [supplierRef, setSupplierRef] = useState('');
  const [note, setNote] = useState('');
  const [quantities, setQuantities] = useState(() => order.lines.map(outstanding));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const lines = quantities.flatMap((qty, index) => (qty > 0 ? [{ index, qty }] : []));
    if (date === '' || date > todayColombo()) return setError(t('purchasing.error.date'));
    if (lines.length === 0) return setError(t('purchasing.error.nothing'));
    const over = lines.some(({ index, qty }) => {
      const line = order.lines[index];
      return !line || qty > outstanding(line);
    });
    if (over) return setError(t('purchasing.error.tooMany'));
    setError('');
    setSaving(true);
    try {
      await receivePurchase({
        requestId,
        orderId: order.id,
        storeId,
        date,
        supplierRef: supplierRef.trim(),
        note: note.trim(),
        lines,
      });
      toast.show(t('purchasing.receive.saved'), { tone: 'success' });
      onClose();
    } catch (caught) {
      const refused = (caught as { code?: string }).code === 'functions/failed-precondition';
      setError(refused ? (caught as Error).message : t('purchasing.error.save'));
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      size="lg"
      onClose={saving ? () => undefined : onClose}
      title={t('purchasing.receive.title')}
      description={t('purchasing.receive.hint')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={saving} disabled={storeId === ''}>
            {t('purchasing.receive.save')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5 pb-2">
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField label={t('purchasing.receive.store')} required>
            <Select
              value={storeId}
              onChange={(event) => setStoreId(event.target.value)}
              options={active.map((store) => ({ value: store.id, label: store.name }))}
            />
          </FormField>
          <FormField label={t('purchasing.receive.date')} required>
            <Input
              type="date"
              max={todayColombo()}
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </FormField>
        </div>
        <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200">
          {order.lines.map((line, index) =>
            outstanding(line) === 0 ? null : (
              <li
                key={`${line.kind}_${line.itemId}`}
                className="grid items-start gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_16rem]"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-neutral-900">{line.name}</p>
                  <p className="text-sm text-neutral-500">
                    {formatLineQty(line.kind, outstanding(line), line.unit)}
                  </p>
                </div>
                <FormField
                  label={t('purchasing.order.quantity', {
                    unit: lineUnitLabel(line.kind, line.unit),
                  })}
                >
                  <LineQuantity
                    kind={line.kind}
                    unit={line.unit}
                    packSize={packSizes.get(line.itemId) ?? 1}
                    value={quantities[index] ?? 0}
                    onChange={(qty) =>
                      setQuantities((current) =>
                        current.map((value, position) => (position === index ? qty : value)),
                      )
                    }
                  />
                </FormField>
              </li>
            ),
          )}
        </ul>
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField label={t('purchasing.receive.supplierRef')}>
            <Input
              maxLength={60}
              value={supplierRef}
              onChange={(event) => setSupplierRef(event.target.value)}
            />
          </FormField>
          <FormField label={t('purchasing.receive.note')}>
            <Input maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} />
          </FormField>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
