import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { t } from '../lib/i18n';
import { parseCompanyDoc, type CompanyDoc } from '../lib/settings';

export type CompanySettingsState =
  | { status: 'loading' }
  | { status: 'ready'; doc: CompanyDoc }
  | { status: 'error'; message: string };

type Stored = { companyId: string; result: CompanySettingsState };

/** Live company name and settings at companies/{companyId}, with defaults filled in. */
export function useCompanySettings(companyId: string | null): CompanySettingsState {
  const [stored, setStored] = useState<Stored | null>(null);

  useEffect(() => {
    if (!companyId) return;
    return onSnapshot(
      doc(db, 'companies', companyId),
      (snapshot) => {
        if (!snapshot.exists()) {
          setStored({ companyId, result: { status: 'error', message: t('error.generic') } });
          return;
        }
        setStored({
          companyId,
          result: { status: 'ready', doc: parseCompanyDoc(snapshot.data()) },
        });
      },
      (error) => setStored({ companyId, result: { status: 'error', message: error.message } }),
    );
  }, [companyId]);

  if (!companyId || stored?.companyId !== companyId) return { status: 'loading' };
  return stored.result;
}
