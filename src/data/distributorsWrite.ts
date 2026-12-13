import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type DocumentReference,
  type WriteBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  CLOSED_ORDER_STATUSES,
  auditAction,
  contactChanges,
  createdValues,
  deactivationBlockers,
  findConflicts,
  parseDistributor,
  storedChanges,
  storedFieldsOf,
  toContactFields,
  toFormValues,
  toStoredFields,
  type Conflicts,
  type ContactFields,
  type ContactFormValues,
  type DeactivationBlocker,
  type Distributor,
  type DistributorFormValues,
  type StoredFields,
} from '../lib/distributors';
import {
  chunkByWrites,
  committableRows,
  planImport,
  type ImportDefaults,
  type ImportPlanRow,
  type ImportRow,
} from '../lib/distributorImport';
import { addAuditEntry, type AuditActor } from './audit';

/** Another distributor already uses the code or phone number. */
export class DuplicateDistributorError extends Error {
  readonly conflicts: Conflicts;
  constructor(conflicts: Conflicts) {
    super('Duplicate distributor code or phone');
    this.name = 'DuplicateDistributorError';
    this.conflicts = conflicts;
  }
}

/** The distributor has an open order or a non-zero balance. */
export class DeactivationBlockedError extends Error {
  readonly blockers: DeactivationBlocker[];
  constructor(blockers: DeactivationBlocker[]) {
    super('Distributor cannot be deactivated');
    this.name = 'DeactivationBlockedError';
    this.blockers = blockers;
  }
}

/** Distributors changed between the import preview and the commit. */
export class StaleImportError extends Error {
  constructor() {
    super('Distributors changed since the preview');
    this.name = 'StaleImportError';
  }
}

function distributorsRef(companyId: string) {
  return collection(db, 'companies', companyId, 'distributors');
}

function auditExtra(distributorId: string, source?: string): Record<string, string> {
  return source ? { distributorId, source } : { distributorId };
}

/**
 * Checks code and phone against the server (never the cache) so two people
 * saving at once cannot both take the same value in the common case. Firestore
 * has no unique constraint, so a true simultaneous race remains possible.
 */
async function assertUnique(
  companyId: string,
  fields: Pick<StoredFields, 'code' | 'phone'>,
  selfId: string | null,
): Promise<void> {
  const [byCode, byPhone] = await Promise.all([
    getDocsFromServer(query(distributorsRef(companyId), where('code', '==', fields.code))),
    getDocsFromServer(query(distributorsRef(companyId), where('phone', '==', fields.phone))),
  ]);
  const others = [...byCode.docs, ...byPhone.docs].map((item) =>
    parseDistributor(item.id, item.data()),
  );
  const conflicts = findConflicts(fields, others, selfId);
  if (conflicts.code || conflicts.phone) throw new DuplicateDistributorError(conflicts);
}

/** Reads the balance and open orders from the server and throws if either blocks deactivation. */
async function assertCanDeactivate(companyId: string, distributorId: string): Promise<void> {
  const [snapshot, open] = await Promise.all([
    getDocFromServer(doc(distributorsRef(companyId), distributorId)),
    getDocsFromServer(
      query(
        collection(db, 'companies', companyId, 'orders'),
        where('distributorId', '==', distributorId),
        where('status', 'not-in', [...CLOSED_ORDER_STATUSES]),
        limit(1),
      ),
    ),
  ]);
  const balance = parseDistributor(distributorId, snapshot.data()).balance;
  const blockers = deactivationBlockers({ balance, hasOpenOrders: !open.empty });
  if (blockers.length > 0) throw new DeactivationBlockedError(blockers);
}

export type SaveResult = { id: string; changed: boolean };

/**
 * Creates a distributor, or updates `previous`, together with its audit entry
 * (distributor.create, distributor.update or distributor.deactivate) in one
 * atomic batch. Throws DuplicateDistributorError for a taken code or phone and
 * DeactivationBlockedError when deactivating one with an open order or balance.
 */
export async function saveDistributor(params: {
  companyId: string;
  actor: AuditActor;
  previous: Distributor | null;
  values: DistributorFormValues;
}): Promise<SaveResult> {
  const { companyId, actor, previous, values } = params;
  const next = toStoredFields(values);
  const before = previous ? storedFieldsOf(previous) : null;
  const changes = before ? storedChanges(before, next) : createdValues(next);
  if (before && Object.keys(changes.new).length === 0)
    return { id: previous?.id ?? '', changed: false };

  await assertUnique(companyId, next, previous?.id ?? null);
  if (previous && previous.active && !next.active) {
    await assertCanDeactivate(companyId, previous.id);
  }

  const ref = previous
    ? doc(distributorsRef(companyId), previous.id)
    : doc(distributorsRef(companyId));
  const batch = writeBatch(db);
  if (previous) {
    batch.update(ref, {
      ...changes.new,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
  } else {
    batch.set(ref, {
      ...next,
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
  }
  addAuditEntry(batch, companyId, actor, {
    what: auditAction(before, next),
    old: changes.old,
    new: changes.new,
    extra: auditExtra(ref.id),
  });
  await batch.commit();
  return { id: ref.id, changed: true };
}

/**
 * A distributor edits its own contact details (action distributor.updateContact):
 * phone, SMS number, email, address and notes, with an audit entry that carries
 * the distributor's own id. Writes only those keys plus updatedAt, which is all
 * the distributors update rule allows a distributor. Returns false
 * when nothing changed.
 *
 * The phone number is not checked against other distributors here: a distributor
 * cannot read their documents. The company sees a clash in the staff edit form.
 */
export async function updateOwnContact(params: {
  companyId: string;
  actor: AuditActor;
  /** Always the signed-in distributor's own id (the session claim). */
  distributorId: string;
  previous: ContactFields;
  values: ContactFormValues;
}): Promise<{ changed: boolean }> {
  const { companyId, actor, distributorId, previous, values } = params;
  const next = toContactFields(values);
  const changes = contactChanges(
    {
      phone: previous.phone,
      smsNumber: previous.smsNumber,
      email: previous.email,
      address: previous.address,
      notes: previous.notes,
    },
    next,
  );
  if (Object.keys(changes.new).length === 0) return { changed: false };

  const ref = doc(distributorsRef(companyId), distributorId);
  const batch = writeBatch(db);
  // No updatedBy: the rule lets a distributor touch the five keys and updatedAt only.
  batch.update(ref, { ...changes.new, updatedAt: serverTimestamp() });
  addAuditEntry(batch, companyId, actor, {
    what: 'distributor.update',
    old: changes.old,
    new: changes.new,
    extra: auditExtra(distributorId, 'self'),
  });
  await batch.commit();
  return { changed: true };
}

/** Sets a distributor inactive (after the blocker checks) or active again. */
export async function setDistributorActive(params: {
  companyId: string;
  actor: AuditActor;
  distributor: Distributor;
  active: boolean;
}): Promise<void> {
  const { companyId, actor, distributor, active } = params;
  const stored = storedFieldsOf(distributor);
  await saveDistributor({
    companyId,
    actor,
    previous: distributor,
    values: { ...toFormValues(stored), active },
  });
}

export type ImportProgress = {
  batch: number;
  batches: number;
  rowsDone: number;
  rowsTotal: number;
};

export type ImportResult = { created: number; updated: number };

/** The commit failed part way: earlier batches were saved. */
export class PartialImportError extends Error {
  readonly rowsDone: number;
  readonly rowsTotal: number;
  constructor(rowsDone: number, rowsTotal: number, cause: unknown) {
    super('Import stopped part way', { cause });
    this.name = 'PartialImportError';
    this.rowsDone = rowsDone;
    this.rowsTotal = rowsTotal;
  }
}

function writeImportRow(
  batch: WriteBatch,
  companyId: string,
  actor: AuditActor,
  row: ImportPlanRow,
  existing: ReadonlyMap<string, Distributor>,
): void {
  if (!row.values) return;
  const next = toStoredFields(row.values);
  const current = row.existingId ? existing.get(row.existingId) : undefined;
  let ref: DocumentReference;
  if (current) {
    ref = doc(distributorsRef(companyId), current.id);
    const changes = storedChanges(storedFieldsOf(current), next);
    batch.update(ref, { ...changes.new, updatedAt: serverTimestamp(), updatedBy: actor.uid });
    addAuditEntry(batch, companyId, actor, {
      what: 'distributor.update',
      old: changes.old,
      new: changes.new,
      extra: auditExtra(ref.id, 'import'),
    });
  } else {
    ref = doc(distributorsRef(companyId));
    batch.set(ref, {
      ...next,
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
    addAuditEntry(batch, companyId, actor, {
      what: 'distributor.create',
      old: {},
      new: { ...next },
      extra: auditExtra(ref.id, 'import'),
    });
  }
}

/**
 * Commits the create and update rows of an import, two writes per row (the
 * distributor and its audit entry), in batches of at most 400 writes. The plan
 * is rebuilt from fresh server data first; if any row would now do something
 * different from the preview, nothing is written (StaleImportError). A failure
 * after the first batch throws PartialImportError; saved batches stay saved, and
 * running the same file again finishes the job because rows match by code.
 */
export async function importDistributors(params: {
  companyId: string;
  actor: AuditActor;
  rows: readonly ImportRow[];
  previewed: readonly ImportPlanRow[];
  defaults: ImportDefaults;
  onProgress?: (progress: ImportProgress) => void;
}): Promise<ImportResult> {
  const { companyId, actor, rows, previewed, defaults, onProgress } = params;

  const snapshot = await getDocsFromServer(distributorsRef(companyId));
  const fresh = snapshot.docs.map((item) => parseDistributor(item.id, item.data()));
  const replanned = planImport(rows, fresh, defaults);
  const stale = previewed.some((row) => {
    const now = replanned.rows.find((candidate) => candidate.rowNumber === row.rowNumber);
    return !now || now.action !== row.action || now.existingId !== row.existingId;
  });
  if (stale) throw new StaleImportError();

  const todo = committableRows(replanned);
  const existing = new Map(fresh.map((item) => [item.id, item]));
  const batches = chunkByWrites(todo);
  let rowsDone = 0;
  const result: ImportResult = { created: 0, updated: 0 };

  for (const [index, chunk] of batches.entries()) {
    onProgress?.({ batch: index + 1, batches: batches.length, rowsDone, rowsTotal: todo.length });
    const batch = writeBatch(db);
    for (const row of chunk) writeImportRow(batch, companyId, actor, row, existing);
    try {
      await batch.commit();
    } catch (error) {
      throw rowsDone > 0 ? new PartialImportError(rowsDone, todo.length, error) : error;
    }
    for (const row of chunk) {
      if (row.action === 'create') result.created += 1;
      else result.updated += 1;
    }
    rowsDone += chunk.length;
  }
  onProgress?.({
    batches: batches.length,
    batch: batches.length,
    rowsDone,
    rowsTotal: todo.length,
  });
  return result;
}
