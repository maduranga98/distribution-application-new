import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import type { StocktakeStatus } from '../lib/stocktake';

/** Stocktake and adjustment-approval callables. The caller's identity comes from their claims. */

export type StartStocktakeResult = { stocktakeId: string; lines: number };
export type FinishStocktakeResult = {
  stocktakeId: string;
  status: StocktakeStatus;
  posted: number;
  noop: boolean;
};
export type DecideAdjustResult = {
  requestId: string;
  status: 'approved' | 'rejected';
  movementId: string;
  noop: boolean;
};

const startCall = httpsCallable<{ location: string; scope: string }, StartStocktakeResult>(
  functions,
  'startStocktake',
  { timeout: 120_000 },
);
const finishCall = httpsCallable<{ stocktakeId: string }, FinishStocktakeResult>(
  functions,
  'finishStocktake',
  { timeout: 300_000 },
);
const cancelCall = httpsCallable<
  { stocktakeId: string },
  { stocktakeId: string; status: StocktakeStatus }
>(functions, 'cancelStocktake');
const decideCall = httpsCallable<
  { requestId: string; decision: 'approve' | 'reject'; note?: string },
  DecideAdjustResult
>(functions, 'approveStockAdjust');

/** Opens a count of one location, freezing the expected quantities. */
export async function startStocktake(location: string, scope: string) {
  return (await startCall({ location, scope })).data;
}

/** Posts the differences, or sends a large count to an owner or manager for approval. */
export async function finishStocktake(stocktakeId: string) {
  return (await finishCall({ stocktakeId })).data;
}

export async function cancelStocktake(stocktakeId: string) {
  return (await cancelCall({ stocktakeId })).data;
}

/** Owner or manager: approve or reject a distributor's adjustment request. */
export async function decideAdjustRequest(
  requestId: string,
  decision: 'approve' | 'reject',
  note = '',
) {
  return (await decideCall({ requestId, decision, note })).data;
}
