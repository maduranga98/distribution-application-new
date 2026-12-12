import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import {
  parseSupportDocs,
  type CompanyCounts,
  type CompanyStatus,
  type CreateCompanyPayload,
  type CreatedCompany,
  type Plan,
  type SupportCollection,
  type SupportDoc,
} from '../lib/platform';
import { isRecord, readInt, readText } from '../lib/readers';

/** Platform callables. Every one is refused unless the caller holds the platformAdmin claim. */

const createCompanyCall = httpsCallable<CreateCompanyPayload, CreatedCompany>(
  functions,
  'createCompany',
  { timeout: 120_000 },
);
const availabilityCall = httpsCallable<
  { name?: string; ownerEmail?: string },
  { nameTaken: boolean; emailTaken: boolean }
>(functions, 'checkCompanyAvailability');
const statusCall = httpsCallable<
  { companyId: string; status: CompanyStatus; reason: string },
  { companyId: string; status: CompanyStatus; usersChanged: number; failed: number }
>(functions, 'setCompanyStatus', { timeout: 300_000 });
const planCall = httpsCallable<
  { companyId: string; plan: Plan },
  { companyId: string; plan: Plan }
>(functions, 'setCompanyPlan');
const ownerPasswordCall = httpsCallable<
  { companyId: string },
  { ownerUid: string; ownerEmail: string; temporaryPassword: string }
>(functions, 'resetOwnerPassword');
const exportCall = httpsCallable<
  { companyId: string },
  { url: string; path: string; expiresAt: string; documents: number }
>(functions, 'exportCompanyData', { timeout: 540_000 });
const refreshCall = httpsCallable<{ companyId: string }, CompanyCounts>(
  functions,
  'refreshCompanyStatsNow',
);
const createUserCall = httpsCallable<
  { email: string; displayName: string },
  { uid: string; email: string; displayName: string; temporaryPassword: string }
>(functions, 'createPlatformUser');
const userActiveCall = httpsCallable<
  { uid: string; active: boolean },
  { uid: string; active: boolean }
>(functions, 'setPlatformUserActive');
const supportCall = httpsCallable<
  { companyId: string; target: string; after?: string | null; limit?: number },
  unknown
>(functions, 'platformSupportRead');

/** The Firebase error code without the "functions/" prefix, or 'unknown'. */
export function platformErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code: unknown }).code;
    if (typeof code === 'string') return code.replace(/^functions\//, '');
  }
  return 'unknown';
}

/** The server's own sentence for a failed call, when it has one. */
export function platformErrorText(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return '';
}

export async function createCompany(payload: CreateCompanyPayload): Promise<CreatedCompany> {
  return (await createCompanyCall(payload)).data;
}

export async function checkAvailability(query: {
  name?: string;
  ownerEmail?: string;
}): Promise<{ nameTaken: boolean; emailTaken: boolean }> {
  return (await availabilityCall(query)).data;
}

export async function setCompanyStatus(companyId: string, status: CompanyStatus, reason: string) {
  return (await statusCall({ companyId, status, reason })).data;
}

export async function setCompanyPlan(companyId: string, plan: Plan): Promise<void> {
  await planCall({ companyId, plan });
}

export async function resetOwnerPassword(companyId: string) {
  return (await ownerPasswordCall({ companyId })).data;
}

export async function exportCompanyData(companyId: string) {
  return (await exportCall({ companyId })).data;
}

export async function refreshCompanyStats(companyId: string): Promise<CompanyCounts> {
  return (await refreshCall({ companyId })).data;
}

export async function createPlatformUser(email: string, displayName: string) {
  return (await createUserCall({ email, displayName })).data;
}

export async function setPlatformUserActive(uid: string, active: boolean): Promise<void> {
  await userActiveCall({ uid, active });
}

/** A company's profile document, as the support reader returns it. */
export type SupportCompany = {
  id: string;
  data: Record<string, unknown>;
  stats: Record<string, unknown> | null;
};

/** Opens a company in support mode: its profile and settings, read-only. Recorded in the audit log. */
export async function supportReadCompany(companyId: string): Promise<SupportCompany> {
  const { data } = await supportCall({ companyId, target: 'company' });
  const body = isRecord(data) ? data : {};
  const company = isRecord(body.company) ? body.company : {};
  return {
    id: typeof company.id === 'string' ? company.id : companyId,
    data: isRecord(company.data) ? company.data : {},
    stats: isRecord(body.stats) ? body.stats : null,
  };
}

export type SupportPage = { docs: SupportDoc[]; next: string | null };

/** One page of a company collection, read-only. */
export async function supportReadCollection(
  companyId: string,
  collection: SupportCollection,
  after: string | null,
  limit = 50,
): Promise<SupportPage> {
  const { data } = await supportCall({ companyId, target: collection, after, limit });
  const body = isRecord(data) ? data : {};
  return {
    docs: parseSupportDocs(body.docs),
    next: typeof body.next === 'string' ? body.next : null,
  };
}


export type DemoResetResult = {
  companyId: string;
  ownerEmail: string;
  ownerPassword: string;
  counts: { distributors: number; products: number; customers: number; orders: number };
};

const resetCall = httpsCallable<Record<string, never>, unknown>(functions, 'resetDemoCompany');

/** Platform admins only: deletes and rebuilds the demo company. */
export async function resetDemoCompany(): Promise<DemoResetResult> {
  const raw = (await resetCall({})).data;
  const data = isRecord(raw) ? raw : {};
  const counts = isRecord(data.counts) ? data.counts : {};
  return {
    companyId: readText(data, 'companyId'),
    ownerEmail: readText(data, 'ownerEmail'),
    ownerPassword: readText(data, 'ownerPassword'),
    counts: {
      distributors: readInt(counts, 'distributors', 0),
      products: readInt(counts, 'products', 0),
      customers: readInt(counts, 'customers', 0),
      orders: readInt(counts, 'orders', 0),
    },
  };
}
