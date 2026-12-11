import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';

type Request = { location: string };
export type RecalcResult = { location: string; products: number; corrected: number };

const callable = httpsCallable<Request, RecalcResult>(functions, 'recalcBalances');

/**
 * Asks the recalcBalances Cloud Function (owners only) to rebuild the balances
 * of one location from its movement history.
 */
export async function recalcBalances(location: string): Promise<RecalcResult> {
  const result = await callable({ location });
  return result.data;
}
