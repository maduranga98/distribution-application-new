import { useMemo } from 'react';
import { useRoutes } from '../../data/useRoutes';
import { useTeamUsers } from '../../data/useTeamUsers';
import { useVehicles } from '../../data/useVehicles';
import type { LiveList } from '../../data/useLive';
import type { Route } from '../../lib/routes';
import type { Scope } from '../../lib/scope';
import type { TeamUser } from '../../lib/teamUsers';
import type { Vehicle } from '../../lib/vehicles';
import { useDistributorOptions, type DistributorOptions } from './useDistributorOptions';
import { useTeamContext } from './useTeamContext';

/** The lists every team tab reads, loaded once by the page. */
export type TeamData = {
  companyId: string;
  scope: Scope | null;
  users: LiveList<TeamUser>;
  vehicles: LiveList<Vehicle>;
  routes: LiveList<Route>;
  distributors: DistributorOptions;
};

export function readyRows<T>(list: LiveList<T>): T[] {
  return list.status === 'ready' ? list.rows : [];
}

/** The first error among the lists, if any. */
export function firstError(...lists: LiveList<unknown>[]): string | undefined {
  for (const list of lists) if (list.status === 'error') return list.message;
  return undefined;
}

export function isLoading(...lists: LiveList<unknown>[]): boolean {
  return lists.some((list) => list.status === 'loading');
}

/**
 * Users, vehicles and routes for the signed-in user's scope, plus the
 * distributors they may choose. A distributor's queries are all filtered by
 * its distributorId claim (see scopedQuery).
 */
export function useTeamData(): TeamData {
  const { companyId, scope } = useTeamContext();
  const users = useTeamUsers(companyId, scope);
  const vehicles = useVehicles(companyId, scope);
  const routes = useRoutes(companyId, scope);
  const distributors = useDistributorOptions();
  return useMemo(
    () => ({ companyId, scope, users, vehicles, routes, distributors }),
    [companyId, scope, users, vehicles, routes, distributors],
  );
}
