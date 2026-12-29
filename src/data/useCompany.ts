import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { isCompanyMode, type CompanyMode } from '../lib/access';
import { reportError } from '../lib/errorReport';
import { t } from '../lib/i18n';
import { turnSavedCopyOff } from '../lib/savedCopy';

export type Company = {
  name: string;
  mode: CompanyMode;
  /** Whether the company may see each distributor's shops (settings.companySeesShopData, default on). */
  companySeesShopData: boolean;
};

export type CompanyState =
  | { status: 'loading' }
  | { status: 'ready'; company: Company }
  | { status: 'error'; message: string };

/** How long the company record may take before the saved copy is suspected. */
const NO_ANSWER_MS = 10_000;

type Stored = { companyId: string; result: CompanyState };

/** Live company profile at companies/{companyId} (name, settings.mode). */
export function useCompany(companyId: string | null): CompanyState {
  const [stored, setStored] = useState<Stored | null>(null);

  useEffect(() => {
    if (!companyId) return;
    // Before giving up, or when nothing has arrived for a while, start this tab
    // again without the browser's saved copy. Only while the company has never
    // arrived: later the user may be typing, and a reload would lose it.
    let arrived = false;
    const retryWithoutSavedCopy = (why: string): boolean => {
      if (arrived || !turnSavedCopyOff()) return false;
      reportError(new Error(`Reloading without the saved copy: ${why}`), { companyId });
      window.location.reload();
      return true;
    };
    const waiting = window.setTimeout(() => retryWithoutSavedCopy('no answer'), NO_ANSWER_MS);
    const fail = (message: string, detail: Record<string, string>) => {
      window.clearTimeout(waiting);
      reportError(new Error(message), { companyId, ...detail });
      setStored({ companyId, result: { status: 'error', message } });
    };
    const unsubscribe = onSnapshot(
      doc(db, 'companies', companyId),
      // Without metadata changes, a server answer that only confirms what the
      // browser's saved copy said (no such document) would never arrive.
      { includeMetadataChanges: true },
      (snapshot) => {
        const data = snapshot.data();
        if (!data) {
          // "Not there" from the saved copy only means the server has not answered yet.
          if (!snapshot.metadata.fromCache && !retryWithoutSavedCopy('record not found')) {
            fail(t('session.error.noCompany', { companyId }), { source: 'company-missing' });
          }
          return;
        }
        window.clearTimeout(waiting);
        arrived = true;
        const settings: unknown = data.settings;
        const rawMode =
          typeof settings === 'object' && settings !== null && 'mode' in settings
            ? settings.mode
            : undefined;
        const rawSees =
          typeof settings === 'object' && settings !== null && 'companySeesShopData' in settings
            ? settings.companySeesShopData
            : undefined;
        setStored({
          companyId,
          result: {
            status: 'ready',
            company: {
              name: typeof data.name === 'string' ? data.name : '',
              mode: isCompanyMode(rawMode) ? rawMode : 'principal',
              companySeesShopData: typeof rawSees === 'boolean' ? rawSees : true,
            },
          },
        });
      },
      (error) => {
        // A refusal by the rules is a real answer; anything else may be the saved copy.
        if (error.code !== 'permission-denied' && retryWithoutSavedCopy(error.code)) return;
        fail(error.message, { source: 'company-read', code: error.code });
      },
    );
    return () => {
      window.clearTimeout(waiting);
      unsubscribe();
    };
  }, [companyId]);

  if (!companyId || stored?.companyId !== companyId) return { status: 'loading' };
  return stored.result;
}
