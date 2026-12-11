import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import type { CompanyMode } from '../lib/access';

type Request = { mode: CompanyMode; confirmation: string };
type Response = { mode: CompanyMode };

const callable = httpsCallable<Request, Response>(functions, 'setCompanyMode');

/**
 * Switches the company mode through the setCompanyMode Cloud Function, which
 * re-checks the caller's role, the typed confirmation and that no distributor
 * beyond 'self' exists, then writes the change and its audit entry.
 */
export async function changeCompanyMode(mode: CompanyMode, confirmation: string): Promise<void> {
  await callable({ mode, confirmation });
}
