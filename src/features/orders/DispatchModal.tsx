import { useId, useState } from 'react';
import { advanceOrder, orderErrorMessage } from '../../data/orderApi';
import { t } from '../../lib/i18n';
import type { Order } from '../../lib/orders';
import { Button, FormField, Input, Modal } from '../../ui';

type Props = {
  open: boolean;
  order: Order;
  onClose: () => void;
  onDone: (grnNo: string) => void;
};

/** Mounted only while open. Records the vehicle and driver, then sends the goods on a GRN. */
export function DispatchModal(props: Props) {
  return props.open ? <DispatchForm {...props} /> : null;
}

function DispatchForm({ order, onClose, onDone }: Props) {
  const formId = useId();
  const [vehicleNo, setVehicleNo] = useState(order.vehicleNo);
  const [driverName, setDriverName] = useState(order.driverName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  const submit = async () => {
    setTouched(true);
    setError(null);
    if (vehicleNo.trim() === '' || driverName.trim() === '') return;
    setBusy(true);
    try {
      const result = await advanceOrder({
        action: 'dispatch',
        orderId: order.id,
        vehicleNo: vehicleNo.trim(),
        driverName: driverName.trim(),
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
      size="sm"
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
        <FormField
          label={t('orders.dispatch.vehicle')}
          required
          error={touched && vehicleNo.trim() === '' ? t('orders.dispatch.required') : undefined}
        >
          <Input
            value={vehicleNo}
            maxLength={40}
            onChange={(event) => setVehicleNo(event.target.value)}
            autoFocus
          />
        </FormField>
        <FormField
          label={t('orders.dispatch.driver')}
          required
          error={touched && driverName.trim() === '' ? t('orders.dispatch.required') : undefined}
        >
          <Input
            value={driverName}
            maxLength={80}
            onChange={(event) => setDriverName(event.target.value)}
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
