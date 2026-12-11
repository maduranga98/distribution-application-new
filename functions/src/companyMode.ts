import { getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

if (getApps().length === 0) initializeApp();

const MODES = ['principal', 'direct'] as const;
type Mode = (typeof MODES)[number];

const SELF_DISTRIBUTOR_ID = 'self';
const ALLOWED_ROLES = ['owner', 'manager'];

function isMode(value: unknown): value is Mode {
  return typeof value === 'string' && (MODES as readonly string[]).includes(value);
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * Switches a company between 'principal' and 'direct' mode.
 *
 * The company, role and identity come only from the caller's Auth custom claims.
 * Allowed only for owners and managers, with the target mode typed as
 * confirmation, and only while no distributor other than 'self' exists. The
 * change and its audit entry are written in one transaction.
 */
export const setCompanyMode = onCall(async (request) => {
  const auth = request.auth;
  if (!auth) throw new HttpsError('unauthenticated', 'Sign in first.');

  const companyId = text(auth.token.companyId);
  const role = text(auth.token.role);
  if (!companyId || !ALLOWED_ROLES.includes(role)) {
    throw new HttpsError('permission-denied', 'Only owners and managers can change the mode.');
  }

  const data: unknown = request.data;
  const requested =
    typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
  const mode = requested.mode;
  if (!isMode(mode)) throw new HttpsError('invalid-argument', 'Unknown company mode.');
  if (text(requested.confirmation).trim().toLowerCase() !== mode) {
    throw new HttpsError('invalid-argument', 'Type the new mode to confirm.');
  }

  const db = getFirestore();
  const companyRef = db.doc(`companies/${companyId}`);

  await db.runTransaction(async (transaction) => {
    const company = await transaction.get(companyRef);
    if (!company.exists) throw new HttpsError('not-found', 'Company not found.');

    const settings: unknown = company.get('settings');
    const storedMode =
      typeof settings === 'object' && settings !== null && 'mode' in settings
        ? (settings as { mode: unknown }).mode
        : undefined;
    const current: Mode = isMode(storedMode) ? storedMode : 'principal';
    if (current === mode) {
      throw new HttpsError('failed-precondition', `The company is already in ${mode} mode.`);
    }

    const distributors = await transaction.get(companyRef.collection('distributors').limit(2));
    if (distributors.docs.some((snapshot) => snapshot.id !== SELF_DISTRIBUTOR_ID)) {
      throw new HttpsError(
        'failed-precondition',
        'The mode cannot change while distributors other than self exist.',
      );
    }

    transaction.update(companyRef, { 'settings.mode': mode });
    transaction.create(companyRef.collection('auditLog').doc(), {
      at: FieldValue.serverTimestamp(),
      what: 'settings.mode',
      who: {
        uid: auth.uid,
        email: text(auth.token.email),
        name: text(auth.token.name),
        role,
      },
      old: { mode: current },
      new: { mode },
    });
  });

  return { mode };
});
