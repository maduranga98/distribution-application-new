import { useCallback } from 'react';
import { doc } from 'firebase/firestore';
import { db } from '../firebase';
import { parsePickList, type PickList } from '../lib/orders';
import { useLiveDoc, type LiveDoc } from './useLive';

/** The pick list of an order (pickLists/{orderId}), live. Readable by owner, manager and store. */
export function usePickList(companyId: string | null, orderId: string | null): LiveDoc<PickList> {
  const createRef = useCallback(
    () => doc(db, 'companies', companyId ?? '', 'pickLists', orderId ?? ''),
    [companyId, orderId],
  );
  return useLiveDoc(
    companyId && orderId ? `${companyId}/pickLists/${orderId}` : null,
    createRef,
    parsePickList,
  );
}
