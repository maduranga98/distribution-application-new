import { useMemo } from 'react';
import { useDistributor, useDistributors } from '../../data/useDistributors';
import { SELF_DISTRIBUTOR_ID } from '../../data/constants';
import type { SelectOption } from '../../ui';
import { useTeamContext } from './useTeamContext';

export type DistributorOptions = {
  loading: boolean;
  /** Active distributors the signed-in user may choose from. */
  options: SelectOption[];
  /** Names of every distributor the user can see, by id. */
  names: ReadonlyMap<string, string>;
  /**
   * Set when there is nothing to choose: a distributor works only on its own,
   * and a direct company has only the self distributor.
   */
  fixedId: string | null;
};

/**
 * The distributors to choose from. A distributor reads only its own document
 * (the rules refuse the whole collection), and a direct company has just 'self'.
 */
export function useDistributorOptions(): DistributorOptions {
  const { companyId, companyName, mode, role, scope } = useTeamContext();
  const ownId = scope?.kind === 'distributor' ? scope.distributorId : null;
  const wholeCompany = scope?.kind === 'company' && mode === 'principal';

  const all = useDistributors(wholeCompany ? companyId : null);
  const own = useDistributor(role === 'distributor' ? companyId : null, ownId);

  return useMemo<DistributorOptions>(() => {
    if (mode === 'direct') {
      return {
        loading: false,
        options: [{ value: SELF_DISTRIBUTOR_ID, label: companyName }],
        names: new Map([[SELF_DISTRIBUTOR_ID, companyName]]),
        fixedId: SELF_DISTRIBUTOR_ID,
      };
    }
    if (role === 'distributor' && ownId) {
      const name = own.status === 'ready' ? own.distributor.name : ownId;
      return {
        loading: own.status === 'loading',
        options: [{ value: ownId, label: name }],
        names: new Map([[ownId, name]]),
        fixedId: ownId,
      };
    }
    if (all.status !== 'ready') {
      return { loading: all.status === 'loading', options: [], names: new Map(), fixedId: null };
    }
    return {
      loading: false,
      options: all.distributors
        .filter((distributor) => distributor.active)
        .map((distributor) => ({ value: distributor.id, label: distributor.name })),
      names: new Map(all.distributors.map((distributor) => [distributor.id, distributor.name])),
      fixedId: null,
    };
  }, [mode, companyName, role, ownId, own, all]);
}
