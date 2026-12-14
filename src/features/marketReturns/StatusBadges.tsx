import {
  CLAIM_STATUS_KEYS,
  RETURN_STATUS_KEYS,
  type ClaimStatus,
  type ReturnStatus,
} from '../../lib/marketReturns';
import { t } from '../../lib/i18n';
import { Badge } from '../../ui';

const RETURN_TONES = {
  collected: 'accent',
  received: 'info',
  inspected: 'warning',
  claimed: 'info',
  settled: 'success',
  rejected: 'danger',
} as const satisfies Record<ReturnStatus, 'accent' | 'info' | 'warning' | 'success' | 'danger'>;

export function ReturnStatusBadge({ status }: { status: ReturnStatus }) {
  return <Badge tone={RETURN_TONES[status]}>{t(RETURN_STATUS_KEYS[status])}</Badge>;
}

const CLAIM_TONES = {
  submitted: 'accent',
  approved: 'success',
  partially_approved: 'warning',
  rejected: 'danger',
  settled: 'success',
} as const satisfies Record<ClaimStatus, 'accent' | 'success' | 'warning' | 'danger'>;

export function ClaimStatusBadge({ status }: { status: ClaimStatus }) {
  return <Badge tone={CLAIM_TONES[status]}>{t(CLAIM_STATUS_KEYS[status])}</Badge>;
}
