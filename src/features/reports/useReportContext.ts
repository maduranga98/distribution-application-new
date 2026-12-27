import { useMemo } from 'react';
import { useReadySession } from '../../app/session-context';
import { distributorNames, productNames, repDirectory, routeNames } from '../../data/names';
import { scopeFor } from '../../lib/scope';
import type { ReportContext } from './types';

/**
 * Who is looking at a report, and loaders for the names of the ids it shows.
 * Null while the user has no usable scope (a distributor without a distributor id).
 */
export function useReportContext(): ReportContext | null {
  const { companyId, company, role, distributorId } = useReadySession();
  const scope = useMemo(() => scopeFor(role, distributorId), [role, distributorId]);
  return useMemo<ReportContext | null>(() => {
    if (!scope) return null;
    return {
      companyId,
      companyName: company.name,
      role,
      mode: company.mode,
      scope,
      isStaff: scope.kind === 'company',
      names: {
        distributors: () => distributorNames(companyId, scope),
        reps: () => repDirectory(companyId, scope),
        routes: () => routeNames(companyId, scope),
        products: (ids) => productNames(companyId, ids),
      },
    };
  }, [companyId, company.name, company.mode, role, scope]);
}
