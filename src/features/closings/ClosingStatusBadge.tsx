import {
  CLOSING_STATUS_KEYS,
  DIFFERENCE_KEYS,
  differenceKind,
  type Closing,
  type ClosingStatus,
} from '../../lib/closings';
import { t } from '../../lib/i18n';
import { Badge } from '../../ui';

const STATUS_TONES = {
  submitted: 'accent',
  adjusted: 'info',
  approved: 'success',
  rejected: 'danger',
} as const satisfies Record<ClosingStatus, 'accent' | 'info' | 'success' | 'danger'>;

export function ClosingStatusBadge({ status }: { status: ClosingStatus }) {
  return <Badge tone={STATUS_TONES[status]}>{t(CLOSING_STATUS_KEYS[status])}</Badge>;
}

const DIFFERENCE_TONES = {
  pending: 'neutral',
  none: 'success',
  short: 'danger',
  over: 'warning',
  mixed: 'danger',
} as const;

/** A badge that says whether the counts matched: working out, matches, short, over or both. */
export function DifferenceBadge({ closing }: { closing: Pick<Closing, 'differences'> }) {
  const kind = differenceKind(closing);
  return <Badge tone={DIFFERENCE_TONES[kind]}>{t(DIFFERENCE_KEYS[kind])}</Badge>;
}
