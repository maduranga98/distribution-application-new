import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { onCall } from 'firebase-functions/v2/https';
import { callable, logTrigger } from '../observe/log';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions/v2';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '../admin';
import { readCaller } from '../auth/caller';
import { runResendSms, runSendTestSms, type SmsActionResult } from './actions';
import { SENDING_SECRETS, smsProvider } from './config';
import { processSms } from './process';

/** The worker: sends a message as soon as it is logged. */
export const onSmsQueued = onDocumentCreated(
  // retry: processSms claims the message with a lease, so a retried event never sends twice at once.
  { document: 'companies/{companyId}/smsLog/{logId}', secrets: SENDING_SECRETS, retry: true },
  async (event) => {
    if (event.data?.get('status') !== 'queued') return;
    const { companyId, logId } = event.params;
    const outcome = await processSms(adminDb(), companyId, logId, smsProvider());
    logTrigger('onSmsQueued', event.params, outcome);
  },
);

/** Most messages one sweep sends; the next sweep takes the rest. */
const SWEEP_LIMIT = 100;

/**
 * Every minute: sends queued messages that are due. This is both the retry
 * schedule (5 minutes, 30 minutes, 2 hours, set by the worker as
 * nextAttemptAt) and the safety net for a message whose trigger never ran.
 */
export const retryQueuedSms = onSchedule(
  { schedule: 'every 1 minutes', secrets: SENDING_SECRETS, timeoutSeconds: 120 },
  async () => {
    const db = adminDb();
    const due = await db
      .collectionGroup('smsLog')
      .where('status', '==', 'queued')
      .where('nextAttemptAt', '<=', Timestamp.now())
      .limit(SWEEP_LIMIT)
      .get();
    const provider = smsProvider();
    for (const doc of due.docs) {
      const companyId = doc.ref.parent.parent?.id;
      if (!companyId) continue;
      try {
        await processSms(db, companyId, doc.id, provider);
      } catch (error) {
        logger.error('SMS retry failed', { companyId, logId: doc.id, error });
      }
    }
  },
);

/** { logId } -> sends a failed message again (owner or manager). */
export const resendSms = onCall<unknown, Promise<SmsActionResult>>(
  { secrets: SENDING_SECRETS },
  callable('resendSms', async (request) =>
    runResendSms(readCaller(request), request.data, adminDb(), smsProvider()),
  ),
);

/** { to } -> sends one test message (owner only). */
export const sendTestSms = onCall<unknown, Promise<SmsActionResult>>(
  { secrets: SENDING_SECRETS },
  callable('sendTestSms', async (request) =>
    runSendTestSms(readCaller(request), request.data, adminDb(), smsProvider()),
  ),
);
