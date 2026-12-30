import { useMemo } from 'react';
import { useStatsDays, type StatsTarget } from '../../data/stats';
import { counter, sumMap, sumTotals, type Counters } from '../../lib/stats';
import type { Achievement } from '../../lib/targets';

const achievementOf = (c: Counters | undefined): Achievement => ({
  sales: counter(c, 'sales'),
  collections: counter(c, 'collections'),
  visits: counter(c, 'shopVisits'),
});

export type Achievements =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; of: (subjectId: string) => Achievement };

/**
 * What every rep, and every distributor, has achieved in a month, from the day
 * totals. The company reads its own totals; a distributor reads its totals.
 */
export function useAchievements(
  companyId: string,
  distributorId: string | null,
  month: string,
): Achievements {
  const target = useMemo<StatsTarget>(
    () =>
      distributorId === null
        ? { kind: 'company' }
        : { kind: 'distributor', id: distributorId, own: true },
    [distributorId],
  );
  const days = useStatsDays(companyId, target, `${month}-01`, `${month}-31`);
  return useMemo<Achievements>(() => {
    if (days.status !== 'ready') return { status: days.status };
    const reps = sumMap(days.rows, 'byRep');
    const distributors = sumMap(days.rows, 'byDistributor');
    if (distributorId !== null) distributors[distributorId] = sumTotals(days.rows);
    return { status: 'ready', of: (id) => achievementOf(distributors[id] ?? reps[id]) };
  }, [days, distributorId]);
}
