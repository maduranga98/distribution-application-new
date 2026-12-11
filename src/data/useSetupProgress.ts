import { useMemo } from 'react';
import type { CompanyMode } from '../lib/access';
import {
  buildChecklist,
  isProfileComplete,
  type ChecklistItem,
  type SetupStep,
} from '../lib/setup';
import { SELF_DISTRIBUTOR_ID } from './constants';
import { useCollectionPresence, type PresenceState } from './useCollectionPresence';
import { useCompanySettings } from './useCompanySettings';

export type SetupProgress =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; items: ChecklistItem[]; doneCount: number; complete: boolean };

function presenceDone(state: PresenceState): boolean | null {
  return state.status === 'ready' ? state.present : null;
}

/** Live first-run checklist; each item ticks as soon as its data exists. */
export function useSetupProgress(companyId: string | null, mode: CompanyMode): SetupProgress {
  const settings = useCompanySettings(companyId);
  const distributors = useCollectionPresence(
    mode === 'principal' ? companyId : null,
    'distributors',
    SELF_DISTRIBUTOR_ID,
  );
  const products = useCollectionPresence(companyId, 'products');
  const stores = useCollectionPresence(companyId, 'stores');
  // Reps are users with the rep role.
  const reps = useCollectionPresence(companyId, 'users', undefined, {
    field: 'role',
    value: 'rep',
  });

  return useMemo<SetupProgress>(() => {
    const failed = [distributors, products, stores, reps].find((state) => state.status === 'error');
    if (settings.status === 'error') return { status: 'error', message: settings.message };
    if (failed?.status === 'error') return { status: 'error', message: failed.message };

    const flags = {
      distributor: mode === 'principal' ? presenceDone(distributors) : true,
      product: presenceDone(products),
      store: presenceDone(stores),
      rep: presenceDone(reps),
    };
    if (settings.status !== 'ready' || Object.values(flags).some((flag) => flag === null)) {
      return { status: 'loading' };
    }

    const done: Record<SetupStep, boolean> = {
      profile: isProfileComplete(settings.doc),
      distributor: flags.distributor === true,
      product: flags.product === true,
      store: flags.store === true,
      rep: flags.rep === true,
    };
    const items = buildChecklist(mode, done);
    const doneCount = items.filter((item) => item.done).length;
    return { status: 'ready', items, doneCount, complete: doneCount === items.length };
  }, [settings, distributors, products, stores, reps, mode]);
}
