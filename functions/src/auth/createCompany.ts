import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { adminAuth, adminDb } from '../admin';
import { requirePlatformAdmin } from './caller';
import { generateTemporaryPassword } from './password';
import { claimsFor, createAuthAccount, removeAuthAccount, userDocument } from './provision';
import { SELF_DISTRIBUTOR_ID } from './roles';
import { createCompanySchema, parseInput, type CreateCompanyInput } from './schemas';

const DEFAULT_SMS_TEMPLATE =
  'Hi {distributorName}, order {orderNo} (bill {billNo}, {amount}) leaves on {dispatchDate} in vehicle {vehicleNo}.';

export function companySettings(input: CreateCompanyInput) {
  return {
    mode: input.mode,
    allowNegativeStock: false,
    smsTemplate: input.smsTemplate ?? DEFAULT_SMS_TEMPLATE,
    vatRate: 18,
    defaultPaymentTermsDays: 30,
    attendanceRequired: true,
    creditLimitMode: 'warn',
    maxRepDiscountPercent: 5,
    allowFreeReturns: false,
  };
}

export type CreateCompanyResult = {
  companyId: string;
  ownerUid: string;
  ownerEmail: string;
  /** Shown once; the owner must change it at first sign-in. */
  temporaryPassword: string;
};

/**
 * Platform admins only. Creates the company, its owner (with a temporary
 * password and claims) and, in 'direct' mode, the self distributor and a
 * default store.
 */
export const createCompany = onCall<unknown, Promise<CreateCompanyResult>>(async (request) => {
  const adminUid = requirePlatformAdmin(request);
  const input = parseInput(createCompanySchema, request.data);

  const db = adminDb();
  const companyRef = db.collection('companies').doc();
  const companyId = companyRef.id;
  const temporaryPassword = generateTemporaryPassword();
  const ownerUid = await createAuthAccount(input.ownerEmail, input.ownerName, temporaryPassword);

  try {
    const owner = {
      companyId,
      role: 'owner' as const,
      email: input.ownerEmail,
      displayName: input.ownerName,
      phone: null,
      distributorId: null,
      vehicleId: null,
      createdBy: adminUid,
    };

    const batch = db.batch();
    batch.set(companyRef, {
      name: input.name,
      mode: input.mode,
      invoicePrefix: input.invoicePrefix,
      timezone: 'Asia/Colombo',
      plan: input.plan,
      active: true,
      createdBy: adminUid,
      createdAt: FieldValue.serverTimestamp(),
      settings: companySettings(input),
    });
    batch.set(companyRef.collection('users').doc(ownerUid), userDocument(ownerUid, owner));

    if (input.mode === 'direct') {
      batch.set(companyRef.collection('distributors').doc(SELF_DISTRIBUTOR_ID), {
        name: input.name,
        code: 'SELF',
        isSelf: true,
        active: true,
        createdBy: adminUid,
        createdAt: FieldValue.serverTimestamp(),
      });
      batch.set(companyRef.collection('stores').doc(), {
        name: 'Main store',
        distributorId: SELF_DISTRIBUTOR_ID,
        isDefault: true,
        active: true,
        createdBy: adminUid,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    await batch.commit();
    await adminAuth().setCustomUserClaims(ownerUid, claimsFor(owner));
  } catch (error) {
    await db.recursiveDelete(companyRef).catch(() => undefined);
    await removeAuthAccount(ownerUid);
    if (error instanceof HttpsError) throw error;
    throw new HttpsError('internal', 'Could not create the company.');
  }

  return { companyId, ownerUid, ownerEmail: input.ownerEmail, temporaryPassword };
});
