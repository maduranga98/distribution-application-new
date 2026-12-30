import {
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { Route, RouteFormValues, RouteOrderUpdate } from '../lib/routes';
import { commitInChunks } from './commitInChunks';

type RouteWrite = {
  name: string;
  code: string;
  area: string;
  repIds: string[];
  visitDays: string[];
  active: boolean;
};

function fields(values: RouteFormValues): RouteWrite {
  return {
    name: values.name.trim(),
    code: values.code.trim().toUpperCase(),
    area: values.area.trim(),
    repIds: values.repIds,
    visitDays: values.visitDays,
    active: values.active,
  };
}

/** Creates a route and returns its id. */
export async function createRoute(
  companyId: string,
  actorUid: string,
  values: RouteFormValues,
): Promise<string> {
  const ref = doc(collection(db, 'companies', companyId, 'routes'));
  await setDoc(ref, {
    ...fields(values),
    distributorId: values.distributorId,
    createdBy: actorUid,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

/** Updates a route. Its distributor never changes. */
export async function updateRoute(
  companyId: string,
  actorUid: string,
  id: string,
  values: RouteFormValues,
): Promise<void> {
  await updateDoc(doc(db, 'companies', companyId, 'routes', id), {
    ...fields(values),
    updatedBy: actorUid,
    updatedAt: serverTimestamp(),
  });
}

/**
 * Makes `routeIds` the routes a rep is assigned to: adds the rep to those that
 * lack them and removes them from the rest. The routes' repIds are the one place
 * assignments are kept.
 */
export async function setRepRoutes(
  companyId: string,
  actorUid: string,
  repId: string,
  routes: readonly Route[],
  routeIds: readonly string[],
): Promise<void> {
  const wanted = new Set(routeIds);
  const changed = routes.filter((route) => route.repIds.includes(repId) !== wanted.has(route.id));
  if (changed.length === 0) return;
  await commitInChunks({
    items: changed,
    writesOf: () => 1,
    write: (batch, route) =>
      batch.update(doc(db, 'companies', companyId, 'routes', route.id), {
        repIds: wanted.has(route.id) ? arrayUnion(repId) : arrayRemove(repId),
        updatedBy: actorUid,
        updatedAt: serverTimestamp(),
      }),
  });
}

/** Saves the order of customers on a route as routeOrder 1..n; only changed customers are written. */
export async function saveRouteOrder(
  companyId: string,
  updates: readonly RouteOrderUpdate[],
): Promise<void> {
  if (updates.length === 0) return;
  await commitInChunks({
    items: updates,
    writesOf: () => 1,
    write: (batch, update) =>
      batch.update(doc(db, 'companies', companyId, 'customers', update.id), {
        routeOrder: update.routeOrder,
      }),
  });
}

/** Puts customers on a route, after the ones already there (positions from `from` + 1). */
export async function addCustomersToRoute(
  companyId: string,
  actorUid: string,
  routeId: string,
  customerIds: readonly string[],
  from: number,
): Promise<void> {
  await commitInChunks({
    items: customerIds.map((id, index) => ({ id, routeOrder: from + index + 1 })),
    writesOf: () => 1,
    write: (batch, item) =>
      batch.update(doc(db, 'companies', companyId, 'customers', item.id), {
        routeId,
        routeOrder: item.routeOrder,
        updatedBy: actorUid,
        updatedAt: serverTimestamp(),
      }),
  });
}
