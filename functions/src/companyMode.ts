import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { callable } from './observe/log';
import { adminDb } from './admin';
import { readCaller } from './auth/caller';
import { parseInput } from './auth/schemas';
import { COMPANY_MODES, SELF_DISTRIBUTOR_ID, type CompanyMode, type Role } from './auth/roles';

const ALLOWED_ROLES: readonly Role[] = ['owner', 'manager'];

export type ModeChangeActor = {
  uid: string;
  companyId: string;
  role: Role;
  email: string;
  name: string;
};

const modeSchema = z.object({
  mode: z.enum(COMPANY_MODES),
  confirmation: z.string().trim().max(20),
});

function isMode(value: unknown): value is CompanyMode {
  return typeof value === 'string' && (COMPANY_MODES as readonly string[]).includes(value);
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * Switches a company between 'principal' and 'direct' mode.
 *
 * Only owners and managers, with the new mode typed as confirmation, and only
 * while no distributor other than 'self' exists. Writes both stored copies of
 * the mode (`mode` and `settings.mode`) and one audit entry in a transaction.
 * Moving to 'direct' also makes sure the 'self' distributor exists.
 */
export async function changeCompanyMode(
  actor: ModeChangeActor,
  input: unknown,
  db: Firestore = adminDb(),
): Promise<CompanyMode> {
  if (!ALLOWED_ROLES.includes(actor.role)) {
    throw new HttpsError('permission-denied', 'Only owners and managers can change the mode.');
  }
  const { mode, confirmation } = parseInput(modeSchema, input);
  if (confirmation.toLowerCase() !== mode) {
    throw new HttpsError('invalid-argument', 'Type the new mode to confirm.');
  }

  const companyRef = db.doc(`companies/${actor.companyId}`);
  await db.runTransaction(async (transaction) => {
    const company = await transaction.get(companyRef);
    if (!company.exists) throw new HttpsError('not-found', 'Company not found.');

    const stored: unknown = company.get('mode') ?? company.get('settings.mode');
    const current: CompanyMode = isMode(stored) ? stored : 'principal';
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

    transaction.update(companyRef, { mode, 'settings.mode': mode });
    if (mode === 'direct' && !distributors.docs.some((d) => d.id === SELF_DISTRIBUTOR_ID)) {
      transaction.create(companyRef.collection('distributors').doc(SELF_DISTRIBUTOR_ID), {
        name: text(company.get('name')),
        code: 'SELF',
        isSelf: true,
        active: true,
        createdBy: actor.uid,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    transaction.create(companyRef.collection('auditLog').doc(), {
      at: FieldValue.serverTimestamp(),
      what: 'settings.mode',
      who: { uid: actor.uid, email: actor.email, name: actor.name, role: actor.role },
      old: { mode: current },
      new: { mode },
    });
  });
  return mode;
}

/** Callable wrapper: identity comes only from the caller's verified custom claims. */
export const setCompanyMode = onCall<unknown, Promise<{ mode: CompanyMode }>>(
  callable('setCompanyMode', async (request) => {
    const caller = readCaller(request);
    const token = request.auth?.token;
    const mode = await changeCompanyMode(
      {
        uid: caller.uid,
        companyId: caller.companyId,
        role: caller.role,
        email: text(token?.email),
        name: text(token?.name),
      },
      request.data,
    );
    return { mode };
  }),
);
