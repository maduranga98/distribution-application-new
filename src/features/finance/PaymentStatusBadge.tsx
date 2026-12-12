import { STATUS_KEYS, STATUS_TONES, type PaymentStatus } from '../../lib/payments';
import { t } from '../../lib/i18n';
import { Badge } from '../../ui';

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  return <Badge tone={STATUS_TONES[status]}>{t(STATUS_KEYS[status])}</Badge>;
}
