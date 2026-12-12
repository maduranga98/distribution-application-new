import { FieldValue, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { callable } from '../observe/log';
import { adminAuth, adminDb } from '../admin';
import { auditData } from '../platform/audit';
import { companyNameKey } from '../platform/fields';
import { requireActivePlatformAdmin } from '../platform/guard';
import { inviteMessage } from '../platform/invite';
import { COMPANY_STATS, initialStats, registryDocument } from '../platform/registry';
import { saveWithDownloadToken } from '../platform/storage';
import { generateTemporaryPassword } from './password';
import { claimsFor, createAuthAccount, removeAuthAccount, userDocument } from './provision';
import { SELF_DISTRIBUTOR_ID, type CompanyMode } from './roles';
import {
  createCompanySchema,
  parseInput,
  type CreateCompanyInput,
  type CredentialMode,
  type Plan,
} from './schemas';

const DEFAULT_SMS_TEMPLATE =
  'Hi {distributorName}, order {orderNo} (bill {billNo}, {amount}) leaves on {dispatchDate} in vehicle {vehicleNo}.';

const LOGO_EXTENSIONS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' } as const;

export function companySettings(input: CreateCompanyInput) {
  return {
    mode: input.mode,
    legalName: input.legalName,
    address: input.address,
    phone: input.phone,
    email: input.email,
    vatRegNo: input.vatRegNo,
    allowNegativeStock: false,
    smsEnabled: input.smsEnabled,
    smsTemplate: input.smsTemplate ?? DEFAULT_SMS_TEMPLATE,
    vatRate: input.vatRate,
    defaultPaymentTermsDays: input.defaultPaymentTermsDays,
    attendanceRequired: true,
    creditLimitMode: 'warn',
    maxRepDiscountPercent: 5,
    allowFreeReturns: false,
  };
}

/** The store every new company starts with. Stock locations name it store_{id}. */
export function defaultStore(mode: CompanyMode, createdBy: string) {
  return {
    name: 'Main store',
    code: 'MAIN',
    address: '',
    managerUid: null,
    managerName: '',
    distributorId: mode === 'direct' ? SELF_DISTRIBUTOR_ID : null,
    isDefault: true,
    active: true,
    createdBy,
    createdAt: FieldValue.serverTimestamp(),
  };
}

export type CreateCompanyResult = {
  companyId: string;
  companyName: string;
  mode: CompanyMode;
  plan: Plan;
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  credentialMode: CredentialMode;
  /** Shown once; the owner must change it at first sign-in. Null when an invite was chosen. */
  temporaryPassword: string | null;
  /** Invite mode: the invitation was queued in the `mail` collection. */
  inviteQueued: boolean;
  /** Invite mode: the password-reset link, so it can be shared if email is not set up. */
  inviteLink: string | null;
  defaultStoreId: string;
  /** Direct mode: the name given to the self distributor. */
  selfDistributorName: string | null;
  /** Null when no logo was sent; false when it was sent but could not be saved. */
  logoSaved: boolean | null;
};

function isAlreadyExists(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 6;
}

/** Removes everything createCompany writes, after a failure that happened once the batch was committed. */
async function rollback(
  db: Firestore,
  companyRef: DocumentReference,
  ownerUid: string,
  nameKey: string,
): Promise<void> {
  await db.recursiveDelete(companyRef).catch(() => undefined);
  await Promise.allSettled([
    db.doc(`platformCompanies/${companyRef.id}`).delete(),
    db.doc(`${COMPANY_STATS}/${companyRef.id}`).delete(),
    db.doc(`platformCompanyNames/${nameKey}`).delete(),
  ]);
  await removeAuthAccount(ownerUid);
}

async function saveLogo(
  companyRef: DocumentReference,
  logo: NonNullable<CreateCompanyInput['logo']>,
): Promise<boolean> {
  try {
    const path = `companies/${companyRef.id}/logo/logo-${Date.now()}.${LOGO_EXTENSIONS[logo.contentType]}`;
    const url = await saveWithDownloadToken(
      path,
      Buffer.from(logo.data, 'base64'),
      logo.contentType,
    );
    await companyRef.update({ 'settings.logoUrl': url, 'settings.logoPath': path });
    return true;
  } catch (error) {
    logger.error('Company logo could not be saved', { companyId: companyRef.id, error });
    return false;
  }
}

/**
 * Platform admins only. Creates the company, its owner (with claims) and a
 * default store; in 'direct' mode also the self distributor. It also writes the
 * console's registry entry (platformCompanies), the company-name uniqueness
 * key, the starting companyStats and an audit entry, all in one batch.
 *
 * The owner gets a temporary password (returned once) or, with credentialMode
 * 'invite', an emailed password-reset link. The company name must be unused and
 * the owner email must not already have an account.
 */
export const createCompany = onCall<unknown, Promise<CreateCompanyResult>>(
  { timeoutSeconds: 120 },
  callable('createCompany', async (request) => {
    const actor = await requireActivePlatformAdmin(request);
    const input = parseInput(createCompanySchema, request.data);
    const nameKey = companyNameKey(input.name);
    if (!nameKey) throw new HttpsError('invalid-argument', 'Invalid name: use letters or digits.');

    const db = adminDb();
    const namesRef = db.doc(`platformCompanyNames/${nameKey}`);
    if ((await namesRef.get()).exists) {
      throw new HttpsError('already-exists', 'A company with this name already exists.');
    }

    const companyRef = db.collection('companies').doc();
    const companyId = companyRef.id;
    const storeRef = companyRef.collection('stores').doc();
    // With an invite nobody is ever told this password: the owner chooses theirs from the link.
    const password = generateTemporaryPassword();
    const ownerUid = await createAuthAccount(input.ownerEmail, input.ownerName, password);
    const selfDistributorName =
      input.mode === 'direct' ? (input.distributorName ?? input.name) : null;

    const owner = {
      companyId,
      role: 'owner' as const,
      email: input.ownerEmail,
      displayName: input.ownerName,
      phone: null,
      distributorId: null,
      vehicleId: null,
      createdBy: actor.uid,
    };

    try {
      const batch = db.batch();
      batch.set(companyRef, {
        name: input.name,
        mode: input.mode,
        invoicePrefix: input.invoicePrefix,
        timezone: input.timezone,
        plan: input.plan,
        status: 'active',
        active: true,
        createdBy: actor.uid,
        createdAt: FieldValue.serverTimestamp(),
        settings: companySettings(input),
      });
      batch.set(companyRef.collection('users').doc(ownerUid), userDocument(ownerUid, owner));
      if (selfDistributorName !== null) {
        batch.set(companyRef.collection('distributors').doc(SELF_DISTRIBUTOR_ID), {
          name: selfDistributorName,
          code: 'SELF',
          isSelf: true,
          active: true,
          createdBy: actor.uid,
          createdAt: FieldValue.serverTimestamp(),
        });
      }
      // Every company gets a default store. In direct mode it belongs to 'self'.
      batch.set(storeRef, defaultStore(input.mode, actor.uid));
      batch.set(
        db.doc(`platformCompanies/${companyId}`),
        registryDocument({
          name: input.name,
          nameKey,
          legalName: input.legalName,
          mode: input.mode,
          plan: input.plan,
          timezone: input.timezone,
          invoicePrefix: input.invoicePrefix,
          ownerUid,
          ownerEmail: input.ownerEmail,
          ownerName: input.ownerName,
          createdBy: actor.uid,
        }),
      );
      batch.set(db.doc(`${COMPANY_STATS}/${companyId}`), initialStats(companyId, input.mode));
      // create() fails if another company took the name since the check above.
      batch.create(namesRef, {
        companyId,
        name: input.name,
        createdAt: FieldValue.serverTimestamp(),
      });
      batch.set(
        db.collection('platformAuditLog').doc(),
        auditData({
          what: 'company.create',
          companyId,
          actor,
          detail: {
            name: input.name,
            mode: input.mode,
            plan: input.plan,
            ownerEmail: input.ownerEmail,
            credentialMode: input.credentialMode,
          },
        }),
      );
      await batch.commit();
    } catch (error) {
      await removeAuthAccount(ownerUid);
      if (isAlreadyExists(error)) {
        throw new HttpsError('already-exists', 'A company with this name already exists.');
      }
      logger.error('createCompany batch failed', { error });
      throw new HttpsError('internal', 'Could not create the company.');
    }

    let inviteLink: string | null = null;
    let inviteQueued = false;
    try {
      await adminAuth().setCustomUserClaims(ownerUid, claimsFor(owner));
      if (input.credentialMode === 'invite') {
        inviteLink = await adminAuth().generatePasswordResetLink(input.ownerEmail);
      }
    } catch (error) {
      logger.error('createCompany owner setup failed', { companyId, error });
      await rollback(db, companyRef, ownerUid, nameKey);
      throw new HttpsError('internal', 'Could not create the company.');
    }

    const logoSaved = input.logo ? await saveLogo(companyRef, input.logo) : null;

    if (inviteLink) {
      const message = inviteMessage({
        companyName: input.name,
        ownerName: input.ownerName,
        link: inviteLink,
      });
      try {
        await db.doc(`mail/invite_${companyId}`).create({ to: [input.ownerEmail], message });
        inviteQueued = true;
      } catch (error) {
        logger.error('Invite email could not be queued', { companyId, error });
      }
    }

    return {
      companyId,
      companyName: input.name,
      mode: input.mode,
      plan: input.plan,
      ownerUid,
      ownerEmail: input.ownerEmail,
      ownerName: input.ownerName,
      credentialMode: input.credentialMode,
      temporaryPassword: input.credentialMode === 'password' ? password : null,
      inviteQueued,
      inviteLink,
      defaultStoreId: storeRef.id,
      selfDistributorName,
      logoSaved,
    };
  }),
);
