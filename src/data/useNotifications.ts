import { useCallback, useState } from 'react';
import { collection, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import type { Role } from '../lib/access';
import {
  parseNotification,
  sortNewestFirst,
  type OrderNotification,
} from '../lib/orderNotifications';
import { useLiveQuery, type LiveList } from './useLive';

/** Most notifications read for the bell. */
export const NOTIFICATIONS_LIMIT = 30;

function audienceOf(role: Role): OrderNotification['audience'] | null {
  if (role === 'owner' || role === 'manager') return 'company';
  if (role === 'store') return 'store';
  if (role === 'distributor') return 'distributor';
  return null;
}

/**
 * The bell's notifications for this role, newest first. The query names the
 * audience (and a distributor its own id), which is what the rules require.
 * A rep has none. Pass `enabled = false` in direct mode, where there are no orders.
 */
export function useNotifications(
  companyId: string | null,
  role: Role,
  distributorId: string | null,
  enabled: boolean,
): LiveList<OrderNotification> {
  const audience = audienceOf(role);
  const usable = enabled && companyId !== null && audience !== null;
  const createQuery = useCallback(() => {
    const ref = collection(db, 'companies', companyId ?? '', 'notifications');
    const filters = [where('audience', '==', audience ?? 'company')];
    if (audience === 'distributor') filters.push(where('distributorId', '==', distributorId ?? ''));
    return query(ref, ...filters, orderBy('createdAt', 'desc'), limit(NOTIFICATIONS_LIMIT));
  }, [companyId, audience, distributorId]);
  const result = useLiveQuery(
    usable ? `${companyId}/notifications/${audience}/${distributorId ?? 'all'}` : null,
    createQuery,
    parseNotification,
  );
  if (result.status !== 'ready') return result;
  return { status: 'ready', rows: sortNewestFirst(result.rows) };
}

function readSeen(key: string): number {
  try {
    const value = Number(window.localStorage.getItem(key));
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}

/** The time the user last opened the bell, kept in this browser. */
export function useLastSeen(key: string): [number, (time: number) => void] {
  const [seen, setSeen] = useState(() => readSeen(key));
  const update = useCallback(
    (time: number) => {
      setSeen(time);
      try {
        window.localStorage.setItem(key, String(time));
      } catch {
        // Storage is unavailable; the bell forgets on reload.
      }
    },
    [key],
  );
  return [seen, update];
}
