import { balanceId, distributorLocation } from '../stock/locations';
import type { LoadingLine } from './model';

/**
 * The warehouse quantity of every line, from the balances postLoading has just
 * re-read inside its transaction (grn/ledger.loadBalances reads the warehouse
 * and the vehicle of every line, keyed by balanceId(location, productId)).
 * A product with no balance document holds nothing. Posting the movements
 * themselves also goes through the GRN ledger (simulate, stageMovements),
 * which the loading plans fit.
 */
export function warehouseQuantities(
  balances: ReadonlyMap<string, number>,
  distributorId: string,
  lines: readonly LoadingLine[],
): Map<string, number> {
  const location = distributorLocation(distributorId);
  return new Map(
    lines.map((line) => [line.productId, balances.get(balanceId(location, line.productId)) ?? 0]),
  );
}
