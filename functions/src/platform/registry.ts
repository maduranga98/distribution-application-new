import { FieldValue } from 'firebase-admin/firestore';
import type { CompanyMode } from '../auth/roles';
import type { Plan } from '../auth/schemas';
import type { CompanyStatus } from './schemas';

export type RegistryInput = {
  name: string;
  nameKey: string;
  legalName: string;
  mode: CompanyMode;
  plan: Plan;
  timezone: string;
  invoicePrefix: string;
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  createdBy: string;
};

/**
 * The platformCompanies/{companyId} document the console lists. Only functions
 * write it, and only platform admins can read it.
 */
export function registryDocument(input: RegistryInput, status: CompanyStatus = 'active') {
  return {
    name: input.name,
    nameKey: input.nameKey,
    legalName: input.legalName,
    mode: input.mode,
    plan: input.plan,
    status,
    timezone: input.timezone,
    invoicePrefix: input.invoicePrefix,
    ownerUid: input.ownerUid,
    ownerEmail: input.ownerEmail,
    ownerName: input.ownerName,
    createdBy: input.createdBy,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };
}

/** The counts shown beside each company. */
export type CompanyCounts = { distributors: number; reps: number; invoices: number };

export const COMPANY_STATS = 'companyStats';

/** The starting companyStats/{companyId} document. Direct companies begin with their self distributor. */
export function initialStats(companyId: string, mode: CompanyMode) {
  const counts: CompanyCounts = { distributors: mode === 'direct' ? 1 : 0, reps: 0, invoices: 0 };
  return { companyId, ...counts, updatedAt: FieldValue.serverTimestamp() };
}
