import { LOADING_STATUS_KEYS, LOADING_STATUS_TONES, type LoadingStatus } from '../../lib/loading';
import { t } from '../../lib/i18n';
import { Badge } from '../../ui';

export function LoadingStatusBadge({ status }: { status: LoadingStatus }) {
  return <Badge tone={LOADING_STATUS_TONES[status]}>{t(LOADING_STATUS_KEYS[status])}</Badge>;
}
