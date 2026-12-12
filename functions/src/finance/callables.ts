import { onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { readCaller } from '../auth/caller';
import { runRecalcPartyBalance, type RecalcResult } from './recalc';
import { runSetPaymentStatus, type SetPaymentStatusResult } from './status';

/**
 * The finance callables. Company, role and distributor come from the caller's
 * verified claims, never from the request.
 */

/** { paymentId, status: 'banked' | 'bounced' | 'cancelled', reason? } -> changes a payment's status. */
export const setPaymentStatus = onCall<unknown, Promise<SetPaymentStatusResult>>(
  callable('setPaymentStatus', async (request) =>
    runSetPaymentStatus(readCaller(request), request.data),
  ),
);

/** { partyType: 'customer' | 'distributor', partyId } -> rebuilds the balance from its documents. Owner only. */
export const recalcPartyBalance = onCall<unknown, Promise<RecalcResult>>(
  { timeoutSeconds: 540, memory: '512MiB' },
  callable('recalcPartyBalance', async (request) =>
    runRecalcPartyBalance(readCaller(request), request.data),
  ),
);
