import { onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { readCaller } from '../auth/caller';
import { runCreateChequeDeposit, type CreateChequeDepositResult } from './deposits';
import { runSetCreditHold, type SetCreditHoldResult } from './creditHold';
import { runRecalcPartyBalance, type RecalcResult } from './recalc';
import { runSendCreditReminders, type SendRemindersResult } from './reminders';
import { runSetPaymentStatus, type SetPaymentStatusResult } from './status';

/**
 * The finance callables. Company, role and distributor come from the caller's
 * verified claims, never from the request.
 */

/** { paymentId, status: 'banked' | 'bounced' | 'cancelled', reason?, bounceCharge?, bouncedAt? } -> changes a payment's status. */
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

/** { customerId, hold, reason? } -> puts a shop on credit hold or takes it off. Owner, manager, or the shop's distributor. */
export const setCreditHold = onCall<unknown, Promise<SetCreditHoldResult>>(
  callable('setCreditHold', async (request) => runSetCreditHold(readCaller(request), request.data)),
);

/** { customerIds, requestId } -> queues one credit.reminder SMS per shop. Owner, manager, or the shops' distributor. */
export const sendCreditReminders = onCall<unknown, Promise<SendRemindersResult>>(
  callable('sendCreditReminders', async (request) =>
    runSendCreditReminders(readCaller(request), request.data),
  ),
);

/** { paymentIds, bankName, accountLast4?, date, requestId } -> a numbered deposit slip; every cheque on it is marked banked. */
export const createChequeDeposit = onCall<unknown, Promise<CreateChequeDepositResult>>(
  callable('createChequeDeposit', async (request) =>
    runCreateChequeDeposit(readCaller(request), request.data),
  ),
);
