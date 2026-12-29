import { logger } from 'firebase-functions/v2';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { CALLABLE_AREAS, readOff, type Area } from '../auth/areas';

/**
 * Structured logging for every callable and trigger. Each entry is one JSON
 * object in Cloud Logging with the same fields, so a problem can be traced by
 * company or document id:
 *
 *   { fn, kind, companyId, uid, role, durationMs, outcome, code?, ids: {...} }
 *
 * Nothing personal is logged: no names, emails, phone numbers or message text.
 */

export type LogFields = Record<string, unknown>;

/** Result or event keys that name a document and are copied into the log as `ids`. */
const ID_KEY = /^[A-Za-z]*Id$|^(billNo|orderNo|grnNo|receiptNo)$/;
const MAX_IDS = 12;

/** The document ids found at the top level of a result or params object. */
export function documentIds(source: unknown): Record<string, string> {
  const ids: Record<string, string> = {};
  if (typeof source !== 'object' || source === null) return ids;
  for (const [key, value] of Object.entries(source)) {
    if (Object.keys(ids).length >= MAX_IDS) break;
    if (ID_KEY.test(key) && typeof value === 'string' && value.length <= 128) ids[key] = value;
  }
  return ids;
}

type Identity = { companyId: string | null; uid: string | null; role: string | null };

function identityOf(request: CallableRequest<unknown>): Identity {
  const token = request.auth?.token;
  const text = (value: unknown): string | null =>
    typeof value === 'string' && value !== '' ? value : null;
  return {
    companyId: text(token?.companyId),
    uid: request.auth?.uid ?? null,
    role: text(token?.role) ?? (token?.platformAdmin === true ? 'platformAdmin' : null),
  };
}

function assertAreaOn(off: readonly string[], area: Area): void {
  if (off.includes(area)) {
    throw new HttpsError('permission-denied', 'Your access profile does not allow this.');
  }
}

/**
 * Wraps a callable handler: logs one structured entry per call (success,
 * client error or internal error) and turns an unexpected exception into a
 * plain `internal` error so no stack trace or internal message reaches the
 * browser. HttpsErrors thrown on purpose pass through unchanged.
 */
export function callable<T>(
  name: string,
  handler: (request: CallableRequest<unknown>) => Promise<T>,
): (request: CallableRequest<unknown>) => Promise<T> {
  return async (request) => {
    const started = Date.now();
    const who = identityOf(request);
    try {
      const area = CALLABLE_AREAS[name];
      if (area) assertAreaOn(readOff(request.auth?.token.off), area);
      const result = await handler(request);
      logger.info(`${name} ok`, {
        fn: name,
        kind: 'callable',
        ...who,
        durationMs: Date.now() - started,
        outcome: 'ok',
        ids: documentIds(result),
      });
      return result;
    } catch (error) {
      const durationMs = Date.now() - started;
      if (error instanceof HttpsError) {
        logger.warn(`${name} refused`, {
          fn: name,
          kind: 'callable',
          ...who,
          durationMs,
          outcome: 'refused',
          code: error.code,
        });
        throw error;
      }
      logger.error(`${name} failed`, {
        fn: name,
        kind: 'callable',
        ...who,
        durationMs,
        outcome: 'error',
        error:
          error instanceof Error ? { name: error.name, message: error.message } : String(error),
      });
      throw new HttpsError('internal', 'Something went wrong. Please try again.');
    }
  };
}

/**
 * Logs the outcome of a trigger run. `params` are the event's path parameters
 * (companyId, document ids); `outcome` is what the handler decided ('applied',
 * 'duplicate', 'ignored', 'rejected' ...).
 */
export function logTrigger(
  name: string,
  params: Record<string, string>,
  outcome: string,
  extra: LogFields = {},
): void {
  const entry = {
    fn: name,
    kind: 'trigger',
    outcome,
    companyId: params.companyId ?? null,
    ids: documentIds(params),
    ...extra,
  };
  if (outcome === 'rejected' || outcome === 'error') logger.warn(`${name} ${outcome}`, entry);
  else logger.info(`${name} ${outcome}`, entry);
}
