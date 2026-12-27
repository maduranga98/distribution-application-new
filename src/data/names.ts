import { collection, doc, documentId, getDoc, getDocs, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { parseDistributor } from '../lib/distributors';
import { parseProduct } from '../lib/products';
import { parseRoute } from '../lib/routes';
import { parseStore } from '../lib/stores';
import { parseVehicle } from '../lib/vehicles';
import { parseTeamUser } from '../lib/teamUsers';
import type { Scope } from '../lib/scope';
import { readCache, writeCache } from './queryCache';
import { scopedQuery } from './scopedQuery';

/**
 * Names for the ids that the statistics hold, loaded when a report needs them.
 * Distributors, reps and routes are small master lists, read once and kept for
 * five minutes. Products are read only for the ids a report shows (30 per
 * query), never the whole catalogue.
 */

export type NameMap = ReadonlyMap<string, string>;
export type ProductName = { name: string; code: string };

const TTL_MS = 5 * 60_000;
const IN_LIMIT = 30;

async function remembered<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = readCache<T>(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = await load();
  writeCache(key, value);
  return value;
}

/** A distributor may read only its own record; listing the collection is refused. */
export function distributorNames(companyId: string, scope: Scope): Promise<NameMap> {
  return remembered(`names/${companyId}/distributors/${scopeText(scope)}`, async () => {
    const all = collection(db, 'companies', companyId, 'distributors');
    const found =
      scope.kind === 'company'
        ? (await getDocs(all)).docs
        : [await getDoc(doc(all, scope.distributorId))].filter((item) => item.exists());
    return new Map(
      found.map((item) => {
        const distributor = parseDistributor(item.id, item.data() ?? {});
        return [item.id, distributor.name || distributor.code || item.id] as const;
      }),
    );
  });
}

function scopeText(scope: Scope): string {
  return scope.kind === 'company' ? 'company' : scope.distributorId;
}

export type RepInfo = { id: string; name: string; distributorId: string; active: boolean };

/** Every rep the user may see (a distributor sees its own), by name. */
export function repDirectory(companyId: string, scope: Scope): Promise<readonly RepInfo[]> {
  return remembered(`names/${companyId}/repList/${scopeText(scope)}`, async () => {
    const snapshot = await getDocs(
      scopedQuery(collection(db, 'companies', companyId, 'users'), scope),
    );
    const reps: RepInfo[] = [];
    for (const item of snapshot.docs) {
      const user = parseTeamUser(item.id, item.data());
      if (user?.role !== 'rep') continue;
      reps.push({
        id: user.uid,
        name: user.displayName || user.repCode || user.uid,
        distributorId: user.distributorId ?? '',
        active: user.active,
      });
    }
    return reps.sort((a, b) => a.name.localeCompare(b.name));
  });
}

export async function repNames(companyId: string, scope: Scope): Promise<NameMap> {
  const reps = await repDirectory(companyId, scope);
  return new Map(reps.map((rep) => [rep.id, rep.name] as const));
}

export function routeNames(companyId: string, scope: Scope): Promise<NameMap> {
  return remembered(`names/${companyId}/routes/${scopeText(scope)}`, async () => {
    const snapshot = await getDocs(
      scopedQuery(collection(db, 'companies', companyId, 'routes'), scope),
    );
    return new Map(
      snapshot.docs.map((item) => {
        const route = parseRoute(item.id, item.data());
        return [item.id, route.name || route.code || item.id] as const;
      }),
    );
  });
}

export function vehicleNames(companyId: string, scope: Scope): Promise<NameMap> {
  return remembered(`names/${companyId}/vehicles/${scopeText(scope)}`, async () => {
    const snapshot = await getDocs(
      scopedQuery(collection(db, 'companies', companyId, 'vehicles'), scope),
    );
    return new Map(
      snapshot.docs.map((item) => {
        const vehicle = parseVehicle(item.id, item.data());
        return [item.id, vehicle.registrationNo || item.id] as const;
      }),
    );
  });
}

export function storeNames(companyId: string): Promise<NameMap> {
  return remembered(`names/${companyId}/stores`, async () => {
    const snapshot = await getDocs(collection(db, 'companies', companyId, 'stores'));
    return new Map(
      snapshot.docs.map((item) => {
        const store = parseStore(item.id, item.data());
        return [item.id, store.name || store.code || item.id] as const;
      }),
    );
  });
}

/** Names and codes of the given products. Ids that no longer exist are left out. */
export async function productNames(
  companyId: string,
  ids: readonly string[],
): Promise<ReadonlyMap<string, ProductName>> {
  const unique = [...new Set(ids)];
  const found = new Map<string, ProductName>();
  const missing: string[] = [];
  for (const id of unique) {
    const hit = readCache<ProductName | null>(`names/${companyId}/product/${id}`);
    if (hit && Date.now() - hit.at < TTL_MS) {
      if (hit.value) found.set(id, hit.value);
    } else {
      missing.push(id);
    }
  }
  const chunks: string[][] = [];
  for (let start = 0; start < missing.length; start += IN_LIMIT) {
    chunks.push(missing.slice(start, start + IN_LIMIT));
  }
  const snapshots = await Promise.all(
    chunks.map((chunk) =>
      getDocs(
        query(collection(db, 'companies', companyId, 'products'), where(documentId(), 'in', chunk)),
      ),
    ),
  );
  const returned = new Set<string>();
  for (const snapshot of snapshots) {
    for (const item of snapshot.docs) {
      const product = parseProduct(item.id, item.data());
      const value = { name: product.name || product.code || item.id, code: product.code };
      returned.add(item.id);
      found.set(item.id, value);
      writeCache(`names/${companyId}/product/${item.id}`, value);
    }
  }
  for (const id of missing) {
    if (!returned.has(id)) writeCache(`names/${companyId}/product/${id}`, null);
  }
  return found;
}
