import { onCall } from 'firebase-functions/v2/https';
import { readCaller } from '../auth/caller';
import { callable } from '../observe/log';
import { runDecideClaim, type DecideClaimResult } from './decide';
import {
  runInspectMarketReturn,
  runReceiveMarketReturn,
  runSubmitClaim,
  type ClaimResult,
  type ReturnActionResult,
} from './handlers';

/**
 * The market return callables. The company, role and distributor come from the
 * caller's verified claims; the request carries only record ids and the user's input.
 */

/** { returnId, lines? } -> 'received'; lines lists the short ones as { index, receivedQty }. */
export const receiveMarketReturn = onCall<unknown, Promise<ReturnActionResult>>(
  callable('receiveMarketReturn', async (request) =>
    runReceiveMarketReturn(readCaller(request), request.data),
  ),
);

/** { returnId, lines: [{ index, outcome, creditAmount?, photoPath? }] } -> 'inspected'. */
export const inspectMarketReturn = onCall<unknown, Promise<ReturnActionResult>>(
  callable('inspectMarketReturn', async (request) =>
    runInspectMarketReturn(readCaller(request), request.data),
  ),
);

/** { returnIds, note? } -> a claim of the inspected claim lines; moves no stock. */
export const submitClaim = onCall<unknown, Promise<ClaimResult>>(
  callable('submitClaim', async (request) => runSubmitClaim(readCaller(request), request.data)),
);

/** { claimId, lines: [{ index, approvedQty, credit }], note? } the company's answer to a claim. */
export const decideClaim = onCall<unknown, Promise<DecideClaimResult>>(
  callable('decideClaim', async (request) => runDecideClaim(readCaller(request), request.data)),
);
