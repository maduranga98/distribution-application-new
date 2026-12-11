import { GRN_STATUS_KEYS, GRN_STATUS_TONES, type GrnStatus } from '../../lib/grn';
import { t } from '../../lib/i18n';
import { Badge } from '../../ui';

export function GrnStatusBadge({ status }: { status: GrnStatus }) {
  return <Badge tone={GRN_STATUS_TONES[status]}>{t(GRN_STATUS_KEYS[status])}</Badge>;
}
