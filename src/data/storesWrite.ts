import {
  collection,
  doc,
  getDocsFromServer,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { diffValues } from '../lib/settings';
import { storeLocation } from '../lib/stockLocations';
import {
  deactivateBlocker,
  findStoreConflicts,
  parseStore,
  toStoreFormValues,
  toStoredStore,
  type DeactivateBlocker,
  type Store,
  type StoreConflicts,
  type StoreFormValues,
} from '../lib/stores';
import { addAuditEntry, type AuditActor } from './audit';
import { SELF_DISTRIBUTOR_ID } from './constants';

/** Another store already uses the code or name. */
export class DuplicateStoreError extends Error {
  readonly conflicts: StoreConflicts;
  constructor(conflicts: StoreConflicts) {
    super('Duplicate store code or name');
    this.name = 'DuplicateStoreError';
    this.conflicts = conflicts;
  }
}

/** The store cannot be deactivated: it is the default store or still holds stock. */
export class StoreBlockedError extends Error {
  readonly blocker: DeactivateBlocker;
  constructor(blocker: DeactivateBlocker) {
    super('Store cannot be deactivated');
    this.name = 'StoreBlockedError';
    this.blocker = blocker;
  }
}

function storesRef(companyId: string) {
  return collection(db, 'companies', companyId, 'stores');
}

/** Checks code and name against the server (never the cache). */
async function assertUnique(
  companyId: string,
  fields: { code: string; name: string },
  selfId: string | null,
): Promise<void> {
  const all = await getDocsFromServer(storesRef(companyId));
  const others = all.docs.map((item) => parseStore(item.id, item.data()));
  const conflicts = findStoreConflicts(fields, others, selfId);
  if (conflicts.code || conflicts.name) throw new DuplicateStoreError(conflicts);
}

export type StoreSaveResult = { id: string; changed: boolean };

/**
 * Creates a store, or updates `previous`. The store and its audit entry commit
 * in one batch. `managerName` is kept on the store so roles that cannot read
 * users can still show it. Throws DuplicateStoreError for a taken code or name,
 * and StoreBlockedError when the change deactivates a store that cannot be.
 */
export async function saveStore(params: {
  companyId: string;
  actor: AuditActor;
  /** 'direct' companies keep their stores under the 'self' distributor. */
  mode: 'principal' | 'direct';
  previous: Store | null;
  values: StoreFormValues;
  managerName: string;
}): Promise<StoreSaveResult> {
  const { companyId, actor, mode, previous, values, managerName } = params;
  const next = toStoredStore(values);
  const before = previous ? toStoredStore(toStoreFormValues(previous)) : null;
  const changes = before ? diffValues(before, next) : { old: {}, new: { ...next } };
  const nameChanged = previous !== null && previous.managerName !== managerName;
  if (before && Object.keys(changes.new).length === 0 && !nameChanged) {
    return { id: previous?.id ?? '', changed: false };
  }

  if (previous && before?.active && !next.active) await assertCanDeactivate(companyId, previous);
  await assertUnique(companyId, { code: next.code, name: next.name }, previous?.id ?? null);

  const ref = previous ? doc(storesRef(companyId), previous.id) : doc(storesRef(companyId));
  const batch = writeBatch(db);
  if (previous) {
    batch.update(ref, {
      ...changes.new,
      managerName,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
  } else {
    batch.set(ref, {
      ...next,
      managerName,
      distributorId: mode === 'direct' ? SELF_DISTRIBUTOR_ID : null,
      isDefault: false,
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
  }
  const action = !before
    ? 'store.create'
    : before.active && !next.active
      ? 'store.deactivate'
      : !before.active && next.active
        ? 'store.reactivate'
        : 'store.update';
  addAuditEntry(batch, companyId, actor, {
    what: action,
    old: changes.old,
    new: nameChanged ? { ...changes.new, managerName } : changes.new,
    extra: { storeId: ref.id },
  });
  await batch.commit();
  return { id: ref.id, changed: true };
}

/** Throws StoreBlockedError unless the store is not the default and holds no stock. */
export async function assertCanDeactivate(companyId: string, store: Store): Promise<void> {
  const [balances, materials] = await Promise.all([
    getDocsFromServer(
      query(
        collection(db, 'companies', companyId, 'stockBalances'),
        where('location', '==', storeLocation(store.id)),
      ),
    ),
    getDocsFromServer(
      query(
        collection(db, 'companies', companyId, 'materialBalances'),
        where('storeId', '==', store.id),
      ),
    ),
  ]);
  const quantities = [...balances.docs, ...materials.docs].map((item) => {
    const qty: unknown = item.get('qty');
    return typeof qty === 'number' ? qty : 0;
  });
  const blocker = deactivateBlocker(store, quantities);
  if (blocker) throw new StoreBlockedError(blocker);
}

/** Deactivates or reactivates a store. Deactivating needs the store to be empty and not the default. */
export async function setStoreActive(params: {
  companyId: string;
  actor: AuditActor;
  mode: 'principal' | 'direct';
  store: Store;
  active: boolean;
}): Promise<void> {
  const { store, active } = params;
  await saveStore({
    companyId: params.companyId,
    actor: params.actor,
    mode: params.mode,
    previous: store,
    values: { ...toStoreFormValues(store), active },
    managerName: store.managerName,
  });
}
