import { onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { readCaller } from '../auth/caller';
import {
  runAdjustClosing,
  runApproveClosing,
  runRejectClosing,
  runResolveShortage,
  type ClosingActionResult,
  type ShortageActionResult,
} from './handlers';

/**
 * The closing callables. The company, role and distributor come from the caller's
 * verified claims; the request carries only the record id and the user's input.
 */

/** { closingId, note? } -> 'approved': stock unloaded, shortages and handover recorded. */
export const approveClosing = onCall<unknown, Promise<ClosingActionResult>>(
  callable('approveClosing', async (request) =>
    runApproveClosing(readCaller(request), request.data),
  ),
);

/** { closingId, note } -> 'rejected'; the rep may resubmit. */
export const rejectClosing = onCall<unknown, Promise<ClosingActionResult>>(
  callable('rejectClosing', async (request) => runRejectClosing(readCaller(request), request.data)),
);

/** { closingId, stock, cash, cheques, chequeCount, note } -> 'adjusted'; both values kept in history. */
export const adjustClosing = onCall<unknown, Promise<ClosingActionResult>>(
  callable('adjustClosing', async (request) => runAdjustClosing(readCaller(request), request.data)),
);

/** { shortageId, resolution, note? } -> the shortage is recovered, written off or waived. */
export const resolveShortage = onCall<unknown, Promise<ShortageActionResult>>(
  callable('resolveShortage', async (request) =>
    runResolveShortage(readCaller(request), request.data),
  ),
);
