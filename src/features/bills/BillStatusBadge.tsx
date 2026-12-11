import { BILL_STATUS_KEYS, billTone, type BillStatus } from '../../lib/bills';
import { t } from '../../lib/i18n';
import { Badge } from '../../ui';

/** A bill's status as a coloured badge. An overdue bill is red and says so. */
export function BillStatusBadge({ status, overdue }: { status: BillStatus; overdue: boolean }) {
  return (
    <Badge tone={billTone(status, overdue)}>
      {t(BILL_STATUS_KEYS[status])}
      {overdue && ` · ${t('bills.overdue')}`}
    </Badge>
  );
}
