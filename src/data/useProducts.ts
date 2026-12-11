import { useCallback } from 'react';
import { collection, doc } from 'firebase/firestore';
import { db } from '../firebase';
import { parseCatalogItem, type CatalogItem, type CatalogKind } from '../lib/catalog';
import { parseProduct, type Product } from '../lib/products';
import { useLiveDoc, useLiveQuery, type LiveDoc, type LiveList } from './useLive';

/** Live list of every product in the company. */
export function useProducts(companyId: string | null): LiveList<Product> {
  const createQuery = useCallback(
    () => collection(db, 'companies', companyId ?? '', 'products'),
    [companyId],
  );
  return useLiveQuery(companyId ? `${companyId}/products` : null, createQuery, parseProduct);
}

/** Live single product. */
export function useProduct(companyId: string | null, id: string | null): LiveDoc<Product> {
  const createRef = useCallback(
    () => doc(db, 'companies', companyId ?? '', 'products', id ?? ''),
    [companyId, id],
  );
  return useLiveDoc(
    companyId && id ? `${companyId}/products/${id}` : null,
    createRef,
    parseProduct,
  );
}

/** Live categories or brands. */
export function useCatalog(companyId: string | null, kind: CatalogKind): LiveList<CatalogItem> {
  const createQuery = useCallback(
    () => collection(db, 'companies', companyId ?? '', kind),
    [companyId, kind],
  );
  return useLiveQuery(companyId ? `${companyId}/${kind}` : null, createQuery, parseCatalogItem);
}
