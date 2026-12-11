import { t } from '../../lib/i18n';
import { ORDER_STATUS_KEYS, ORDER_STATUS_TONES, type OrderStatus } from '../../lib/orders';
import { Badge } from '../../ui';

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <Badge tone={ORDER_STATUS_TONES[status]}>{t(ORDER_STATUS_KEYS[status])}</Badge>;
}
