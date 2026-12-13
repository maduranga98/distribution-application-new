import { useMemo } from 'react';
import { useReadySession } from '../../app/session-context';
import { useCan } from '../../app/useCan';
import { useRepShortages } from '../../data/useClosings';
import { useCompanySettings } from '../../data/useCompanySettings';
import { t } from '../../lib/i18n';
import { scopeFor } from '../../lib/scope';
import { Card } from '../../ui';
import { ShortagesTable } from '../closings/ShortagesTable';
import { useClosingNames } from '../closings/useClosingNames';

/** The shortages raised against one rep, with the resolve action. */
export function RepShortagesTab({ repId }: { repId: string }) {
  const session = useReadySession();
  const canReview = useCan('closing.review');
  const scope = useMemo(
    () => scopeFor(session.role, session.distributorId),
    [session.role, session.distributorId],
  );
  const shortages = useRepShortages(session.companyId, scope);
  const names = useClosingNames(scope);
  const settings = useCompanySettings(session.companyId);
  const rows = useMemo(
    () => (shortages.status === 'ready' ? shortages.rows.filter((row) => row.repId === repId) : []),
    [shortages, repId],
  );
  const approvalValue =
    settings.status === 'ready' ? settings.doc.settings.stockAdjustApprovalValue : 0;

  return (
    <Card flush title={t('shortages.title')}>
      <ShortagesTable
        rows={rows}
        names={names}
        loading={shortages.status === 'loading' || names.loading}
        error={shortages.status === 'error' ? shortages.message : (names.error ?? undefined)}
        role={session.role}
        canResolve={canReview}
        approvalValue={approvalValue}
        hideRep
      />
    </Card>
  );
}
