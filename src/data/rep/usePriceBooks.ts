import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../../firebase';
import {
  indexOverrides,
  parsePriceList,
  parsePriceListItem,
  type PriceList,
  type PriceListItem,
} from '../../lib/priceLists';
import { NO_PRICE_BOOK, type PriceBook } from '../../lib/repBilling';

/** The price lists in use by this rep's shops, each with its overrides, kept for offline billing. */
export function usePriceBooks(companyId: string, listIds: readonly string[]) {
  const [lists, setLists] = useState<Record<string, PriceList | null>>({});
  const [items, setItems] = useState<Record<string, PriceListItem[]>>({});
  const key = [...new Set(listIds.filter(Boolean))].sort().join(',');

  useEffect(() => {
    if (!key) return;
    const stops = key.split(',').flatMap((id) => [
      onSnapshot(collection(db, 'companies', companyId, 'priceLists', id, 'items'), (snapshot) =>
        setItems((old) => ({
          ...old,
          [id]: snapshot.docs.map((d) => parsePriceListItem(d.id, d.data())),
        })),
      ),
    ]);
    stops.push(
      onSnapshot(collection(db, 'companies', companyId, 'priceLists'), (snapshot) =>
        setLists(
          Object.fromEntries(snapshot.docs.map((d) => [d.id, parsePriceList(d.id, d.data())])),
        ),
      ),
    );
    return () => stops.forEach((stop) => stop());
  }, [companyId, key]);

  return useMemo(() => {
    const books = new Map<string, PriceBook>();
    for (const [id, list] of Object.entries(lists)) {
      books.set(id, { list, overrides: indexOverrides(items[id] ?? []) });
    }
    return (listId: string): PriceBook => books.get(listId) ?? NO_PRICE_BOOK;
  }, [lists, items]);
}
