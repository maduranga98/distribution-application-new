import { useMemo } from 'react';
import { useReadySession } from '../../app/session-context';
import { useClosings } from '../../data/useClosings';
import { t } from '../../lib/i18n';
import { Card } from '../../ui';
import { ClosingsTable } from './ClosingsTable';
import { useClosingNames } from './useClosingNames';
import { scopeFor } from '../../lib/scope';

/**
 * A distributor's closings, for a tab of its profile. Takes only the distributor
 * id, so it can be registered in the profile tab registry with one line.
 * A distributor sees its own closings whatever id is passed (the query is
 * filtered by its claim); company staff see the closings of `distributorId`.
 */
export function ClosingsTab({ distributorId }: { distributorId: string }) {
  const session = useReadySession();
  const scope = useMemo(
    () =>
      session.role === 'distributor'
        ? scopeFor(session.role, session.distributorId)
        : ({ kind: 'distributor', distributorId } as const),
    [session.role, session.distributorId, distributorId],
  );
  const closings = useClosings(session.companyId, scope);
  const names = useClosingNames(scope);
  const rows = closings.status === 'ready' ? closings.rows : [];
  const loading = closings.status === 'loading' || names.loading;
  const error = closings.status === 'error' ? closings.message : (names.error ?? undefined);

  return (
    <Card flush title={t('closings.title')}>
      <ClosingsTable rows={rows} names={names} loading={loading} error={error} />
    </Card>
  );
}
