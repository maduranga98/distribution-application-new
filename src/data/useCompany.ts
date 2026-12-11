import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { isCompanyMode, type CompanyMode } from '../lib/access';
import { t } from '../lib/i18n';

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

type Stored = { companyId: string; result: CompanyState };

/** Live company profile at companies/{companyId} (name, settings.mode). */
export function useCompany(companyId: string | null): CompanyState {
  const [stored, setStored] = useState<Stored | null>(null);

  useEffect(() => {
    if (!companyId) return;
    return onSnapshot(
      doc(db, 'companies', companyId),
      (snapshot) => {
        const data = snapshot.data();
        if (!data) {
          setStored({ companyId, result: { status: 'error', message: t('error.generic') } });
          return;
        }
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
      (error) => setStored({ companyId, result: { status: 'error', message: error.message } }),
    );
  }, [companyId]);

  if (!companyId || stored?.companyId !== companyId) return { status: 'loading' };
  return stored.result;
}
