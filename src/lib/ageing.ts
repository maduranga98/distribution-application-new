/**
 * Outstanding and ageing: how long an open amount has been past its due date.
 * Dates are YYYY-MM-DD in Colombo; money is integer LKR cents.
 */

export const AGEING_BUCKETS = ['current', 'd1to30', 'd31to60', 'd61to90', 'over90'] as const;
export type AgeingBucket = (typeof AGEING_BUCKETS)[number];

const DAY_MS = 86_400_000;

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** The bucket of an amount due on `dueDate`, looked at on `asOf`. Not yet due is 'current'. */
export function bucketOf(dueDate: string, asOf: string): AgeingBucket {
  const late = daysBetween(dueDate, asOf);
  if (late <= 0) return 'current';
  if (late <= 30) return 'd1to30';
  if (late <= 60) return 'd31to60';
  if (late <= 90) return 'd61to90';
  return 'over90';
}

export type OpenItem = {
  partyId: string;
  partyName: string;
  dueDate: string;
  /** Cents still owed. */
  due: number;
};

export type AgeingRow = {
  partyId: string;
  partyName: string;
  items: number;
  buckets: Record<AgeingBucket, number>;
  total: number;
  /** Days the oldest open item is past due; 0 when none is. */
  oldestDays: number;
};

function emptyBuckets(): Record<AgeingBucket, number> {
  return { current: 0, d1to30: 0, d31to60: 0, d61to90: 0, over90: 0 };
}

/** Groups open items by party into ageing rows, largest balance first. */
export function ageParties(items: readonly OpenItem[], asOf: string): AgeingRow[] {
  const rows = new Map<string, AgeingRow>();
  for (const item of items) {
    if (item.due <= 0) continue;
    const row = rows.get(item.partyId) ?? {
      partyId: item.partyId,
      partyName: item.partyName,
      items: 0,
      buckets: emptyBuckets(),
      total: 0,
      oldestDays: 0,
    };
    row.items += 1;
    row.buckets[bucketOf(item.dueDate, asOf)] += item.due;
    row.total += item.due;
    row.oldestDays = Math.max(row.oldestDays, daysBetween(item.dueDate, asOf));
    rows.set(item.partyId, row);
  }
  return [...rows.values()].sort(
    (a, b) => b.total - a.total || a.partyName.localeCompare(b.partyName),
  );
}
