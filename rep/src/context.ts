import { createContext, useContext } from 'react';
import type { OutboxEntry } from '../../src/data/rep/outbox';
import type { RepData } from '../../src/data/rep/useRepData';
import type { RepIdentity } from '../../src/lib/repDocs';

export type RepContextValue = {
  rep: RepIdentity;
  data: RepData;
  outbox: OutboxEntry[];
  online: boolean;
  signOut: () => Promise<void>;
};

export const RepContext = createContext<RepContextValue | null>(null);

export function useRep(): RepContextValue {
  const value = useContext(RepContext);
  if (!value) throw new Error('useRep must be used inside the rep app shell');
  return value;
}
