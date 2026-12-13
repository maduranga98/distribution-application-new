import { useCallback, useMemo } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../../firebase';
import { useDistributors } from '../../data/useDistributors';
import { useLoad } from '../../data/useLoad';
import { isRecord, readText } from '../../lib/readers';
import type { Payment } from '../../lib/payments';

/** Most distinct customers looked up by name for one list. */
const CUSTOMER_LOOKUPS = 150;

export type PartyNames = {
  /** The name of a distributor or customer payer, or its id while unknown. */
  nameOf: (payment: Pick<Payment, 'type' | 'partyId'>) => string;
  distributorNames: ReadonlyMap<string, string>;
  loading: boolean;
};

/**
 * Names for the payer column. Distributors come from the live list (company
 * staff) and customers are read one by one for the payments on screen, since
 * a list of every customer would be large. An unreadable customer shows its id.
 */
export function usePartyNames(
  companyId: string,
  payments: readonly Payment[],
  staff: boolean,
): PartyNames {
  const distributors = useDistributors(staff ? companyId : null);
  const customerIds = useMemo(
    () =>
      [...new Set(payments.filter((p) => p.type === 'customer').map((p) => p.partyId))].slice(
        0,
        CUSTOMER_LOOKUPS,
      ),
    [payments],
  );
  const key = customerIds.length === 0 ? null : `${companyId}/${customerIds.join(',')}`;
  const load = useCallback(async () => {
    const entries = await Promise.all(
      customerIds.map(async (id): Promise<[string, string]> => {
        try {
          const snapshot = await getDoc(doc(db, 'companies', companyId, 'customers', id));
          const data: unknown = snapshot.data();
          return [id, isRecord(data) ? readText(data, 'name') : ''];
        } catch {
          return [id, ''];
        }
      }),
    );
    return new Map(entries.filter(([, name]) => name !== ''));
  }, [companyId, customerIds]);
  const { state: customers } = useLoad(key, load);

  return useMemo(() => {
    const distributorNames = new Map(
      distributors.status === 'ready' ? distributors.distributors.map((d) => [d.id, d.name]) : [],
    );
    const customerNames =
      customers.status === 'ready' ? customers.value : new Map<string, string>();
    return {
      distributorNames,
      // A distributor does not load the distributor list at all, so it must not wait for it.
      loading:
        (staff && distributors.status === 'loading') ||
        (key !== null && customers.status === 'loading'),
      nameOf: (payment) =>
        (payment.type === 'distributor'
          ? distributorNames.get(payment.partyId)
          : customerNames.get(payment.partyId)) ?? payment.partyId,
    };
  }, [distributors, customers, key, staff]);
}
