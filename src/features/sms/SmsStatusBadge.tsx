import { t } from '../../lib/i18n';
import { SMS_STATUS_KEYS, type SmsStatus } from '../../lib/smsLog';
import { Badge } from '../../ui';

const TONES = {
  queued: 'neutral',
  sent: 'accent',
  delivered: 'success',
  failed: 'danger',
} as const satisfies Record<SmsStatus, 'neutral' | 'accent' | 'success' | 'danger'>;

export function SmsStatusBadge({ status }: { status: SmsStatus }) {
  return <Badge tone={TONES[status]}>{t(SMS_STATUS_KEYS[status])}</Badge>;
}
