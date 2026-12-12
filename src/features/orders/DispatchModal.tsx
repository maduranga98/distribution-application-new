import { useId, useState } from 'react';
import { advanceOrder, orderErrorMessage } from '../../data/orderApi';
import { todayColombo } from '../../lib/dates';
import { validateDispatch, type DispatchValues } from '../../lib/dispatch';
import { parseLkMobile, toLocalMobile } from '../../lib/distributors';
import { t } from '../../lib/i18n';
import type { Order } from '../../lib/orders';
import { Button, FormField, Input, Modal, Textarea } from '../../ui';

type Props = {
  open: boolean;
  order: Order;
  onClose: () => void;
  onDone: (grnNo: string) => void;
};

/** Mounted only while open. Records the delivery details, then sends the goods on a GRN. */
export function DispatchModal(props: Props) {
  return props.open ? <DispatchForm {...props} /> : null;
}

function DispatchForm({ order, onClose, onDone }: Props) {
  const formId = useId();
  const today = todayColombo();
  const [values, setValues] = useState<DispatchValues>({
    vehicleNo: order.vehicleNo,
    driverName: order.driverName,
    driverPhone: order.driverPhone === '' ? '' : toLocalMobile(order.driverPhone),
    expectedDate: order.expectedDate,
    note: order.dispatchNote,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const errors = validateDispatch(values, today);
  const shown = (field: keyof DispatchValues): string | undefined => {
    const key = touched ? errors[field] : undefined;
    return key ? t(key) : undefined;
  };
  const set = (patch: Partial<DispatchValues>) =>
    setValues((current) => ({ ...current, ...patch }));

  const submit = async () => {
    setTouched(true);
    setError(null);
    if (Object.keys(errors).length > 0) return;
    setBusy(true);
    try {
      const result = await advanceOrder({
        action: 'dispatch',
        orderId: order.id,
        vehicleNo: values.vehicleNo.trim(),
        driverName: values.driverName.trim(),
        driverPhone: parseLkMobile(values.driverPhone, true) ?? '',
        expectedDate: values.expectedDate,
        note: values.note.trim(),
      });
      onDone(result.grnNo ?? '');
    } catch (caught) {
      setError(orderErrorMessage(caught));
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={busy ? () => undefined : onClose}
      title={t('orders.dispatch.title', { number: order.orderNo })}
      description={t('orders.dispatch.description')}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={busy}>
            {t('orders.dispatch.confirm')}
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
        className="flex flex-col gap-3"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label={t('orders.dispatch.vehicle')} required error={shown('vehicleNo')}>
            <Input
              value={values.vehicleNo}
              maxLength={40}
              onChange={(event) => set({ vehicleNo: event.target.value })}
              autoFocus
            />
          </FormField>
          <FormField label={t('orders.dispatch.expected')} required error={shown('expectedDate')}>
            <Input
              type="date"
              min={today}
              value={values.expectedDate}
              onChange={(event) => set({ expectedDate: event.target.value })}
            />
          </FormField>
          <FormField label={t('orders.dispatch.driver')} required error={shown('driverName')}>
            <Input
              value={values.driverName}
              maxLength={80}
              onChange={(event) => set({ driverName: event.target.value })}
            />
          </FormField>
          <FormField label={t('orders.dispatch.phone')} required error={shown('driverPhone')}>
            <Input
              type="tel"
              inputMode="tel"
              placeholder="07XXXXXXXX"
              value={values.driverPhone}
              maxLength={20}
              onChange={(event) => set({ driverPhone: event.target.value })}
            />
          </FormField>
        </div>
        <FormField label={t('orders.dispatch.note')}>
          <Textarea
            rows={3}
            maxLength={300}
            value={values.note}
            onChange={(event) => set({ note: event.target.value })}
          />
        </FormField>
        <p className="text-sm text-neutral-500">{t('orders.dispatch.smsHint')}</p>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
