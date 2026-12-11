import { useMemo } from 'react';
import { useReadySession } from '../../app/session-context';
import { useCompanySettings } from '../../data/useCompanySettings';
import { useDistributor, useDistributors } from '../../data/useDistributors';
import { useStoreList } from '../../data/useStores';
import { SELF_DISTRIBUTOR_ID } from '../../data/constants';
import type { CompanyDoc } from '../../lib/settings';

export type GrnNames = {
  /** Distributor id -> name. A distributor user sees only its own. */
  distributors: ReadonlyMap<string, string>;
  /** Distributor id -> phone and address, for the printed copy. */
  distributorDetails: ReadonlyMap<string, { phone: string; address: string }>;
  /** Active distributors (not the company itself), for a select. Company staff only. */
  distributorOptions: readonly { value: string; label: string }[];
  stores: ReadonlyMap<string, string>;
  company: CompanyDoc | null;
  loading: boolean;
  error: string | null;
};

/**
 * Names for the GRN screens: distributors, stores and the company profile.
 * Company staff read the whole distributor list; a distributor may read only
 * its own document, so it asks for that one.
 */
export function useGrnNames(): GrnNames {
  const session = useReadySession();
  const staff = session.role !== 'distributor';
  const all = useDistributors(staff ? session.companyId : null);
  const own = useDistributor(staff ? null : session.companyId, session.distributorId);
  const stores = useStoreList(session.companyId);
  const settings = useCompanySettings(session.companyId);

  return useMemo(() => {
    const distributors = new Map<string, string>();
    const details = new Map<string, { phone: string; address: string }>();
    const companyName = settings.status === 'ready' ? settings.doc.name : '';
    const add = (id: string, name: string, phone: string, address: string) => {
      distributors.set(id, name);
      details.set(id, { phone, address });
    };
    if (staff && all.status === 'ready') {
      for (const item of all.distributors) add(item.id, item.name, item.phone, item.address);
    }
    if (!staff && own.status === 'ready') {
      add(own.distributor.id, own.distributor.name, own.distributor.phone, own.distributor.address);
    }
    if (!distributors.has(SELF_DISTRIBUTOR_ID)) {
      add(SELF_DISTRIBUTOR_ID, companyName, '', '');
    }

    const states = [staff ? all : own, stores, settings];
    const failed = states.find((state) => state.status === 'error');
    const missingOwn = !staff && own.status === 'missing';
    return {
      distributors,
      distributorDetails: details,
      distributorOptions:
        staff && all.status === 'ready'
          ? all.distributors
              .filter((item) => item.active && item.id !== SELF_DISTRIBUTOR_ID)
              .map((item) => ({ value: item.id, label: `${item.code} · ${item.name}` }))
          : [],
      stores: new Map(stores.status === 'ready' ? stores.rows.map((s) => [s.id, s.name]) : []),
      company: settings.status === 'ready' ? settings.doc : null,
      loading: states.some((state) => state.status === 'loading'),
      error: failed && 'message' in failed ? failed.message : missingOwn ? '' : null,
    };
  }, [staff, all, own, stores, settings]);
}
