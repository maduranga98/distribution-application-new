/**
 * Pure arithmetic behind the distributor's home page: what each small card
 * shows, worked out from the few documents it reads. Money is integer LKR cents.
 */

import { basisPoints } from './stats';
import { totalStuck, type MarketClaim, type MarketReturn } from './marketReturns';
import type { Payment } from './payments';
import type { Target } from './targets';
import type { Vehicle } from './vehicles';
import { addDays } from './dates';

// ------------------------------------------------------------ month vs target

export type MonthProgress = {
  sales: number;
  salesTarget: number;
  /** Basis points, null when no target is set. */
  salesBp: number | null;
  collections: number;
  collectionTarget: number;
  collectionBp: number | null;
  /** How many reps have a target this month. */
  repsWithTarget: number;
};

/**
 * The month's sales and collections against the distributor's own target, as
 * assigned by the company. Where it has none, the sum of its reps' targets.
 */
export function monthProgress(
  sales: number,
  collections: number,
  targets: readonly Target[],
): MonthProgress {
  const own = targets.find((target) => target.repId === '');
  const reps = targets.filter((target) => target.repId !== '');
  const salesTarget = own?.salesTarget || reps.reduce((sum, target) => sum + target.salesTarget, 0);
  const collectionTarget =
    own?.collectionTarget || reps.reduce((sum, target) => sum + target.collectionTarget, 0);
  return {
    sales,
    salesTarget,
    salesBp: salesTarget > 0 ? basisPoints(sales, salesTarget) : null,
    collections,
    collectionTarget,
    collectionBp: collectionTarget > 0 ? basisPoints(collections, collectionTarget) : null,
    repsWithTarget: reps.filter((t) => t.salesTarget > 0 || t.collectionTarget > 0).length,
  };
}

// ------------------------------------------------------------- loading board

export type LoadingBoard = {
  /** Active vehicles with a posted loading for the day. */
  loaded: Vehicle[];
  /** Active vehicles with none yet. */
  notLoaded: Vehicle[];
  /** Vehicles with a draft loading started but not posted. */
  drafts: number;
};

/** Which of the distributor's vehicles have been loaded on `date`. */
export function loadingBoard(
  vehicles: readonly Vehicle[],
  loadingsOnDate: readonly { vehicleId: string; status: string }[],
): LoadingBoard {
  const posted = new Set(
    loadingsOnDate.filter((l) => l.status === 'posted').map((l) => l.vehicleId),
  );
  const draft = new Set(loadingsOnDate.filter((l) => l.status === 'draft').map((l) => l.vehicleId));
  const active = vehicles.filter((vehicle) => vehicle.active);
  const loaded = active.filter((vehicle) => posted.has(vehicle.id));
  const notLoaded = active.filter((vehicle) => !posted.has(vehicle.id));
  return { loaded, notLoaded, drafts: notLoaded.filter((v) => draft.has(v.id)).length };
}

// -------------------------------------------------------------------- cheques

export type ChequesDue = {
  today: { count: number; amount: number };
  tomorrow: { count: number; amount: number };
};

/** Shop cheques still in hand (status 'received') dated today or tomorrow. */
export function chequesDue(rows: readonly Payment[], today: string): ChequesDue {
  const tomorrow = addDays(today, 1);
  const out: ChequesDue = {
    today: { count: 0, amount: 0 },
    tomorrow: { count: 0, amount: 0 },
  };
  for (const row of rows) {
    if (row.type !== 'customer' || row.method !== 'cheque' || row.status !== 'received') continue;
    const bucket =
      row.chequeDate === today ? out.today : row.chequeDate === tomorrow ? out.tomorrow : null;
    if (!bucket) continue;
    bucket.count += 1;
    bucket.amount += row.amount;
  }
  return out;
}

// ---------------------------------------------------------- claims and returns

export type ReturnsSummary = {
  /** Claims sent to the company and not yet decided. */
  openClaims: number;
  openClaimsValue: number;
  /** Cost value still in the returns area (collected, received, or waiting on a claim). */
  stuckValue: number;
  /** Returns waiting to be received or inspected. */
  waiting: number;
};

export function returnsSummary(
  returns: readonly MarketReturn[],
  claims: readonly MarketClaim[],
): ReturnsSummary {
  const open = claims.filter((claim) => claim.status === 'submitted');
  return {
    openClaims: open.length,
    openClaimsValue: open.reduce((sum, claim) => sum + claim.totalValue, 0),
    stuckValue: totalStuck(returns),
    waiting: returns.filter((r) => r.status === 'collected' || r.status === 'received').length,
  };
}

// ----------------------------------------------------------------------- cash

export type CashToday = { opening: number; cashIn: number; cashOut: number; closing: number };

/** Opening cash plus today's entries (positive in, negative out). */
export function cashToday(opening: number, amounts: readonly number[]): CashToday {
  const cashIn = amounts.filter((a) => a > 0).reduce((sum, a) => sum + a, 0);
  const cashOut = amounts.filter((a) => a < 0).reduce((sum, a) => sum - a, 0);
  return { opening, cashIn, cashOut, closing: opening + cashIn - cashOut };
}

// ---------------------------------------------------------------- stock value

/** Quantity times cost per unit, summed. Balances at zero or below add nothing. */
export function stockValueOf(
  balances: readonly { productId: string; qty: number }[],
  costs: ReadonlyMap<string, number>,
): number {
  return balances.reduce(
    (sum, balance) =>
      sum + (balance.qty > 0 ? balance.qty * (costs.get(balance.productId) ?? 0) : 0),
    0,
  );
}
