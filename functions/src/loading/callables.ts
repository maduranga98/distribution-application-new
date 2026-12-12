import { onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { readCaller } from '../auth/caller';
import { runCancelLoading, runPostLoading, type LoadingActionResult } from './handlers';

/**
 * The loading callables. The company, role and distributor come from the
 * caller's verified claims; the request carries only the loading id and the
 * user's input.
 */

/**
 * { loadingId } -> numbers the loading (LD-000123), moves every line from the
 * distributor's warehouse to the vehicle and sets 'posted'. When the warehouse
 * cannot serve a line nothing is written and the short lines are returned.
 */
export const postLoading = onCall<unknown, Promise<LoadingActionResult>>(
  callable('postLoading', async (request) => runPostLoading(readCaller(request), request.data)),
);

/**
 * { loadingId, reason } -> 'cancelled' (a posted loading from which nothing has
 * been sold); the goods go back to the warehouse.
 */
export const cancelLoading = onCall<unknown, Promise<LoadingActionResult>>(
  callable('cancelLoading', async (request) => runCancelLoading(readCaller(request), request.data)),
);
