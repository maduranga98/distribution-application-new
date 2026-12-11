import { useCallback, useMemo } from 'react';
import { collection } from 'firebase/firestore';
import { db } from '../firebase';
import { scopeKey, type Scope } from '../lib/scope';
import { parseTeamUser, sortUsers, type TeamUser } from '../lib/teamUsers';
import { scopedQuery } from './scopedQuery';
import { useLiveQuery, type LiveList } from './useLive';

const parse = (id: string, data: unknown): TeamUser | null => parseTeamUser(id, data);

/**
 * Live users of the company (owners and managers) or of the caller's
 * distributor (a distributor: the query adds where('distributorId','==',claim)).
 * The scope is null when the claim is missing; then nothing is queried.
 */
export function useTeamUsers(companyId: string, scope: Scope | null): LiveList<TeamUser> {
  const key = scope ? `users/${companyId}/${scopeKey(scope)}` : null;
  const createQuery = useCallback(
    () =>
      scopedQuery(
        collection(db, 'companies', companyId, 'users'),
        scope ?? { kind: 'distributor', distributorId: '' },
      ),
    [companyId, scope],
  );
  const live = useLiveQuery<TeamUser | null>(key, createQuery, parse);
  return useMemo<LiveList<TeamUser>>(() => {
    if (live.status !== 'ready') return live;
    const users = live.rows.filter((row): row is TeamUser => row !== null);
    return { status: 'ready', rows: sortUsers(users) };
  }, [live]);
}
