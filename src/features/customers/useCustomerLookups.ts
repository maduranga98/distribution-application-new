import { useMemo } from 'react';
import { useRoutes } from '../../data/useRoutes';
import { usePriceLists } from '../../data/usePriceLists';
import { useTeamUsers } from '../../data/useTeamUsers';
import type { PriceList } from '../../lib/priceLists';
import type { Route } from '../../lib/routes';
import type { Scope } from '../../lib/scope';
import type { TeamUser } from '../../lib/teamUsers';
import { useDistributorOptions } from '../team/useDistributorOptions';

export type CustomerLookups = {
  loading: boolean;
  routes: Route[];
  /** Active reps. */
  reps: TeamUser[];
  priceLists: PriceList[];
  routeNames: ReadonlyMap<string, string>;
  repNames: ReadonlyMap<string, string>;
  priceListNames: ReadonlyMap<string, string>;
  distributorNames: ReadonlyMap<string, string>;
};

/**
 * Routes, reps, price lists and distributor names for customer forms, filters
 * and tables. Routes and reps follow the caller's scope: a distributor sees only
 * its own, company staff see everyone's.
 */
export function useCustomerLookups(companyId: string, scope: Scope | null): CustomerLookups {
  const routes = useRoutes(companyId, scope);
  const users = useTeamUsers(companyId, scope);
  const priceLists = usePriceLists(companyId);
  const distributors = useDistributorOptions();

  return useMemo<CustomerLookups>(() => {
    const routeRows = routes.status === 'ready' ? routes.rows : [];
    const repRows =
      users.status === 'ready' ? users.rows.filter((user) => user.role === 'rep') : [];
    const listRows = priceLists.status === 'ready' ? priceLists.rows : [];
    return {
      loading:
        routes.status === 'loading' ||
        users.status === 'loading' ||
        priceLists.status === 'loading' ||
        distributors.loading,
      routes: routeRows,
      reps: repRows.filter((rep) => rep.active),
      priceLists: listRows.filter((list) => list.active),
      routeNames: new Map(routeRows.map((route) => [route.id, route.name])),
      repNames: new Map(repRows.map((rep) => [rep.uid, rep.displayName])),
      priceListNames: new Map(listRows.map((list) => [list.id, list.name])),
      distributorNames: distributors.names,
    };
  }, [routes, users, priceLists, distributors]);
}
