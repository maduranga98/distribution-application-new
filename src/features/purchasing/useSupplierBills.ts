import { useMemo } from 'react';
import { useReadySession } from '../../app/session-context';
import { useCompanyEntries } from '../../data/useCompanyAccounts';
import { usePurchaseReceipts } from '../../data/usePurchasing';
import { supplierBills } from '../../lib/purchasing';

/** Receipts joined with the accounts book. Only an owner or a manager reads the book. */
export function useSupplierBills() {
  const session = useReadySession();
  const money = session.role === 'owner' || session.role === 'manager';
  const receipts = usePurchaseReceipts(session.companyId);
  const entries = useCompanyEntries(money ? session.companyId : null);
  const bills = useMemo(
    () =>
      supplierBills(
        receipts.status === 'ready' ? receipts.rows : [],
        entries.status === 'ready' ? entries.rows : [],
      ),
    [receipts, entries],
  );
  const loading = receipts.status === 'loading' || (money && entries.status === 'loading');
  const error =
    receipts.status === 'error'
      ? receipts.message
      : money && entries.status === 'error'
        ? entries.message
        : undefined;
  return { bills, money, loading, error };
}
