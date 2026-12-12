import type { CompanyMode } from '../../lib/access';
import { t } from '../../lib/i18n';
import type { CompanyStatus, Plan } from '../../lib/platform';
import { Badge } from '../../ui';

export function ModeBadge({ mode }: { mode: CompanyMode }) {
  return <Badge tone={mode === 'direct' ? 'warning' : 'accent'}>{t(`mode.${mode}`)}</Badge>;
}

export function PlanBadge({ plan }: { plan: Plan }) {
  return <Badge tone="neutral">{t(`platform.plan.${plan}`)}</Badge>;
}

export function StatusBadge({ status }: { status: CompanyStatus }) {
  return (
    <Badge tone={status === 'active' ? 'success' : 'danger'}>
      {t(`platform.status.${status}`)}
    </Badge>
  );
}
