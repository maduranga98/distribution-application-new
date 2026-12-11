import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';

export const PROJECT = 'demo-distribution';
export const COMPANY_A = 'co-a';
export const COMPANY_B = 'co-b';

export type Claims = Record<string, string>;

export const USERS = {
  ownerA: { uid: 'owner-a', claims: { companyId: COMPANY_A, role: 'owner' } },
  managerA: { uid: 'manager-a', claims: { companyId: COMPANY_A, role: 'manager' } },
  storeA: { uid: 'store-a', claims: { companyId: COMPANY_A, role: 'store' } },
  distributorA1: {
    uid: 'dist-user-1',
    claims: { companyId: COMPANY_A, role: 'distributor', distributorId: 'd1' },
  },
  distributorA2: {
    uid: 'dist-user-2',
    claims: { companyId: COMPANY_A, role: 'distributor', distributorId: 'd2' },
  },
  repA1: {
    uid: 'rep1',
    claims: { companyId: COMPANY_A, role: 'rep', distributorId: 'd1', vehicleId: 'v1' },
  },
  ownerB: { uid: 'owner-b', claims: { companyId: COMPANY_B, role: 'owner' } },
} as const;

export type UserKey = keyof typeof USERS;

export async function createEnv(services: {
  firestore?: boolean;
  storage?: boolean;
}): Promise<RulesTestEnvironment> {
  return initializeTestEnvironment({
    projectId: PROJECT,
    ...(services.firestore
      ? { firestore: { rules: readFileSync('firestore.rules', 'utf8') } }
      : {}),
    ...(services.storage ? { storage: { rules: readFileSync('storage.rules', 'utf8') } } : {}),
  });
}

export function as(env: RulesTestEnvironment, key: UserKey) {
  const user = USERS[key];
  return env.authenticatedContext(user.uid, user.claims);
}
