import { useCallback } from 'react';
import { doc } from 'firebase/firestore';
import { db } from '../firebase';
import { parseCustomer, type Customer } from '../lib/customers';
import { useLiveDoc, type LiveDoc } from './useLive';

const parse = (id: string, data: unknown): Customer => parseCustomer(id, data);

/** Live single customer. The rules refuse the read when it is not in the caller's scope. */
export function useCustomer(companyId: string | null, id: string | null): LiveDoc<Customer> {
  const createRef = useCallback(
    () => doc(db, 'companies', companyId ?? '', 'customers', id ?? ''),
    [companyId, id],
  );
  return useLiveDoc(companyId && id ? `customer/${companyId}/${id}` : null, createRef, parse);
}
