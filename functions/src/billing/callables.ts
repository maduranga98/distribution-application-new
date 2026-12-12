import { onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { readCaller } from '../auth/caller';
import { runCancelBill, type CancelBillResult } from './cancel';
import { runCreateManualBill, type ManualBillResult } from './manual';
import { runResendBillNotice, type ResendNoticeResult } from './resend';

/**
 * The bill callables. Company, role and distributor come from the caller's
 * verified claims. Bills made for an order are made by advanceOrder (bill).
 */

/** { distributorId, clientRef, note, lines: [{ productId, qty, unitPrice, lineDiscount }], creditOverride? } */
export const createManualBill = onCall<unknown, Promise<ManualBillResult>>(
  callable('createManualBill', async (request) =>
    runCreateManualBill(readCaller(request), request.data),
  ),
);

/** { billId, reason } -> cancels an unpaid bill and reverses its balance entry. Owner only. */
export const cancelBill = onCall<unknown, Promise<CancelBillResult>>(
  callable('cancelBill', async (request) => runCancelBill(readCaller(request), request.data)),
);

/** { billId } -> emails and texts the distributor the bill details again. */
export const resendBillNotice = onCall<unknown, Promise<ResendNoticeResult>>(
  callable('resendBillNotice', async (request) =>
    runResendBillNotice(readCaller(request), request.data),
  ),
);
