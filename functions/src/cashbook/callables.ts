import { onCall } from 'firebase-functions/v2/https';
import { readCaller } from '../auth/caller';
import { callable } from '../observe/log';
import {
  runCloseCashDay,
  runRecordBankDeposit,
  type CloseDayResult,
  type DepositResult,
} from './handlers';

/** { amount, bank, date, reference?, requestId } -> the bank deposit entry. */
export const recordBankDeposit = onCall<unknown, Promise<DepositResult>>(
  callable('recordBankDeposit', async (request) =>
    runRecordBankDeposit(readCaller(request), request.data),
  ),
);

/** { date, counted } -> the day's opening, closing and the counted difference. */
export const closeCashDay = onCall<unknown, Promise<CloseDayResult>>(
  callable('closeCashDay', async (request) => runCloseCashDay(readCaller(request), request.data)),
);
