/**
 * The credit overview of one distributor: open amounts by ageing bucket (from
 * lib/ageing.ts), the shops furthest past due, the promises that were broken
 * and the shops on hold. Money is integer LKR cents; dates are YYYY-MM-DD.
 */

import {
  AGEING_BUCKETS,
  ageParties,
  type AgeingBucket,
  type AgeingRow,
  type OpenItem,
} from './ageing';
import type { FollowUp } from './followUps';

export const TOP_OVERDUE = 10;

export type HeldShop = {
  id: string;
  name: string;
  balance: number;
  reason: string;
  since: Date | null;
};

export type CreditOverview = {
  /** Cents open in each bucket, across all shops. */
  buckets: Record<AgeingBucket, number>;
  total: number;
  overdue: number;
  /** The shops with the most past due (everything but 'current'), at most TOP_OVERDUE. */
  topOverdue: AgeingRow[];
  broken: FollowUp[];
  held: HeldShop[];
};

export function buildCreditOverview(input: {
  items: readonly OpenItem[];
  today: string;
  followUps: readonly FollowUp[];
  held: readonly HeldShop[];
}): CreditOverview {
  const rows = ageParties(input.items, input.today);
  const buckets: Record<AgeingBucket, number> = {
    current: 0,
    d1to30: 0,
    d31to60: 0,
    d61to90: 0,
    over90: 0,
  };
  for (const row of rows)
    for (const bucket of AGEING_BUCKETS) buckets[bucket] += row.buckets[bucket];
  const total = AGEING_BUCKETS.reduce((sum, bucket) => sum + buckets[bucket], 0);

  const pastDue = (row: AgeingRow): number => row.total - row.buckets.current;
  const topOverdue = rows
    .filter((row) => pastDue(row) > 0)
    .sort((a, b) => pastDue(b) - pastDue(a) || a.partyName.localeCompare(b.partyName))
    .slice(0, TOP_OVERDUE);

  return {
    buckets,
    total,
    overdue: total - buckets.current,
    topOverdue,
    broken: input.followUps
      .filter((row) => row.type === 'promise' && row.status === 'broken')
      .sort((a, b) => b.dueDate.localeCompare(a.dueDate) || a.id.localeCompare(b.id)),
    held: [...input.held].sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name)),
  };
}
