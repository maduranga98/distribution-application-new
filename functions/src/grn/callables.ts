import { onCall } from 'firebase-functions/v2/https';
import { readCaller } from '../auth/caller';
import {
  runApproveGrn,
  runCancelGrn,
  runRejectGrn,
  runSendGrn,
  type GrnActionResult,
} from './handlers';

/**
 * The GRN callables. The company, role and distributor come from the caller's
 * verified claims; the request carries only the GRN id and the user's input.
 */

/** { grnId } -> validates stock, numbers the GRN, moves it to 'sent' and posts grn_out. */
export const sendGrn = onCall<unknown, Promise<GrnActionResult>>(async (request) =>
  runSendGrn(readCaller(request), request.data),
);

/** { grnId, lines: [{ productId, qtyReceived, reason?, shortageAction? }] } -> 'approved'. */
export const approveGrn = onCall<unknown, Promise<GrnActionResult>>(async (request) =>
  runApproveGrn(readCaller(request), request.data),
);

/** { grnId, reason } -> 'rejected'; the goods return to the store. */
export const rejectGrn = onCall<unknown, Promise<GrnActionResult>>(async (request) =>
  runRejectGrn(readCaller(request), request.data),
);

/** { grnId, reason? } -> 'cancelled' (draft or sent only); transit movements are reversed. */
export const cancelGrn = onCall<unknown, Promise<GrnActionResult>>(async (request) =>
  runCancelGrn(readCaller(request), request.data),
);
