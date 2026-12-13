import { addDays, daysBetween } from './creditRiskPlan';

/**
 * What the daily cheque reminder says, as pure functions. chequeReminders.ts
 * reads the cheques still 'received', asks this, and writes one notification
 * per distributor for the cheques that fall due today and tomorrow, and one
 * for the cheques that are more than 7 days past their date.
 */

/** A cheque this many days past its date, or more, is stale. */
export const STALE_AFTER_DAYS = 7;

/** Most cheque ids named in one notification. */
export const MAX_NAMED = 50;

export type PendingCheque = {
  id: string;
  distributorId: string;
  /** YYYY-MM-DD printed on the cheque; '' when none (such a cheque is never reminded). */
  chequeDate: string;
};

export type ChequeReminder = {
  /** Deterministic id: one notification of each kind per distributor and day. */
  id: string;
  type: 'due' | 'stale';
  distributorId: string;
  dueToday: number;
  dueTomorrow: number;
  stale: number;
  /** due: today plus tomorrow; stale: the stale ones. */
  count: number;
  chequeIds: string[];
};

export function planChequeReminders(input: {
  today: string;
  cheques: readonly PendingCheque[];
}): ChequeReminder[] {
  const tomorrow = addDays(input.today, 1);
  type Bucket = { today: string[]; tomorrow: string[]; stale: string[] };
  const byDistributor = new Map<string, Bucket>();
  for (const cheque of input.cheques) {
    if (cheque.chequeDate === '' || cheque.distributorId === '') continue;
    const bucket = byDistributor.get(cheque.distributorId) ?? {
      today: [],
      tomorrow: [],
      stale: [],
    };
    if (cheque.chequeDate === input.today) bucket.today.push(cheque.id);
    else if (cheque.chequeDate === tomorrow) bucket.tomorrow.push(cheque.id);
    else if (daysBetween(cheque.chequeDate, input.today) > STALE_AFTER_DAYS)
      bucket.stale.push(cheque.id);
    byDistributor.set(cheque.distributorId, bucket);
  }

  const reminders: ChequeReminder[] = [];
  for (const [distributorId, bucket] of [...byDistributor].sort(([a], [b]) => a.localeCompare(b))) {
    const counts = {
      dueToday: bucket.today.length,
      dueTomorrow: bucket.tomorrow.length,
      stale: bucket.stale.length,
    };
    if (counts.dueToday + counts.dueTomorrow > 0) {
      reminders.push({
        id: `cheques_due_${distributorId}_${input.today}`,
        type: 'due',
        distributorId,
        ...counts,
        count: counts.dueToday + counts.dueTomorrow,
        chequeIds: [...bucket.today, ...bucket.tomorrow].sort().slice(0, MAX_NAMED),
      });
    }
    if (counts.stale > 0) {
      reminders.push({
        id: `cheques_stale_${distributorId}_${input.today}`,
        type: 'stale',
        distributorId,
        ...counts,
        count: counts.stale,
        chequeIds: [...bucket.stale].sort().slice(0, MAX_NAMED),
      });
    }
  }
  return reminders;
}
