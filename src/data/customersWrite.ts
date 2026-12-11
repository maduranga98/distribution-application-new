import {
  arrayUnion,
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
import { checkMerge, mergedNote, type MergeProblem } from '../lib/customerMerge';
import {
  committableRows,
  planImport,
  writesForRow,
  type ImportContext,
  type ImportPlanRow,
  type ImportRow,
} from '../lib/customerImport';
import type { CustomerRequest } from '../lib/customerRequests';
import {
  auditAction,
  canDeactivate,
  createdValues,
  findCodeConflict,
  parseCustomer,
  storedChanges,
  storedFieldsOf,
  toFormValues,
  toStoredFields,
  type Customer,
  type CustomerFormValues,
  type StoredFields,
} from '../lib/customers';
import { todayColombo } from '../lib/dates';
import { addAuditEntry, type AuditActor } from './audit';
import { commitInChunks, type Progress } from './commitInChunks';

export type { Progress } from './commitInChunks';
export { PartialWriteError } from './commitInChunks';

/** Another customer of the same distributor already uses the code. */
export class DuplicateCodeError extends Error {
  constructor() {
    super('Duplicate customer code');
    this.name = 'DuplicateCodeError';
  }
}

/** The customer owes (or is owed) money, so it cannot be deactivated. */
export class DeactivationBlockedError extends Error {
  constructor() {
    super('Customer has an outstanding balance');
    this.name = 'DeactivationBlockedError';
  }
}

/** The customer already has an opening balance. */
export class OpeningExistsError extends Error {
  constructor() {
    super('Opening balance already recorded');
    this.name = 'OpeningExistsError';
  }
}

/** The merge is not allowed (see checkMerge). */
export class MergeNotAllowedError extends Error {
  readonly problem: MergeProblem;
  constructor(problem: MergeProblem) {
    super(`Merge not allowed: ${problem}`);
    this.name = 'MergeNotAllowedError';
    this.problem = problem;
  }
}

/** Customers changed between the import preview and the commit. */
export class StaleImportError extends Error {
  constructor() {
    super('Customers changed since the preview');
    this.name = 'StaleImportError';
  }
}

function customersRef(companyId: string) {
  return collection(db, 'companies', companyId, 'customers');
}

function adjustmentsRef(companyId: string) {
  return collection(db, 'companies', companyId, 'balanceAdjustments');
}

function auditExtra(
  customerId: string,
  distributorId: string,
  source?: string,
): Record<string, string> {
  const extra: Record<string, string> = { customerId, distributorId };
  if (source) extra.source = source;
  return extra;
}

/**
 * Checks the code against the server (never the cache) so two people saving at
 * once cannot both take it in the common case. Firestore has no unique
 * constraint, so a true simultaneous race remains possible.
 */
async function assertUniqueCode(
  companyId: string,
  distributorId: string,
  code: string,
  selfId: string | null,
): Promise<void> {
  const snapshot = await getDocsFromServer(
    query(
      customersRef(companyId),
      where('distributorId', '==', distributorId),
      where('code', '==', code),
    ),
  );
  const others = snapshot.docs.map((item) => parseCustomer(item.id, item.data()));
  if (findCodeConflict(code, others, selfId)) throw new DuplicateCodeError();
}

function newCustomerData(next: StoredFields, distributorId: string, actor: AuditActor) {
  return {
    ...next,
    distributorId,
    createdAt: serverTimestamp(),
    createdBy: actor.uid,
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  };
}

export type SaveResult = { id: string; changed: boolean };

/**
 * Creates a customer for `distributorId`, or updates `previous`, with its audit
 * entry (customer.create, customer.update, customer.deactivate or
 * customer.reactivate) in one atomic batch. Throws DuplicateCodeError for a
 * taken code and DeactivationBlockedError when deactivating a customer with a
 * balance. `distributorId` comes from the caller's claims (see
 * creatorDistributorId), never from the form.
 */
export async function saveCustomer(params: {
  companyId: string;
  actor: AuditActor;
  distributorId: string;
  previous: Customer | null;
  values: CustomerFormValues;
}): Promise<SaveResult> {
  const { companyId, actor, distributorId, previous, values } = params;
  const next = toStoredFields(values);
  const before = previous ? storedFieldsOf(previous) : null;
  const changes = before ? storedChanges(before, next) : createdValues(next);
  if (previous && Object.keys(changes.new).length === 0) return { id: previous.id, changed: false };

  await assertUniqueCode(companyId, distributorId, next.code, previous?.id ?? null);
  if (
    previous &&
    previous.active &&
    !next.active &&
    !canDeactivate(await currentBalance(companyId, previous))
  ) {
    throw new DeactivationBlockedError();
  }

  const ref = previous ? doc(customersRef(companyId), previous.id) : doc(customersRef(companyId));
  const batch = writeBatch(db);
  if (previous) {
    batch.update(ref, { ...next, updatedAt: serverTimestamp(), updatedBy: actor.uid });
  } else {
    batch.set(ref, newCustomerData(next, distributorId, actor));
  }
  addAuditEntry(batch, companyId, actor, {
    what: auditAction(before, next),
    old: changes.old,
    new: changes.new,
    extra: auditExtra(ref.id, distributorId),
  });
  await batch.commit();
  return { id: ref.id, changed: true };
}

/** The balance on the server right now, so a stale screen cannot deactivate a customer who owes. */
async function currentBalance(
  companyId: string,
  customer: Customer,
): Promise<Pick<Customer, 'balance'>> {
  const snapshot = await getDocFromServer(doc(customersRef(companyId), customer.id));
  return snapshot.exists() ? parseCustomer(snapshot.id, snapshot.data()) : customer;
}

/** Sets a customer inactive (when it owes nothing) or active again. */
export async function setCustomerActive(params: {
  companyId: string;
  actor: AuditActor;
  customer: Customer;
  active: boolean;
}): Promise<void> {
  const { companyId, actor, customer, active } = params;
  await saveCustomer({
    companyId,
    actor,
    distributorId: customer.distributorId,
    previous: customer,
    values: { ...toFormValues(storedFieldsOf(customer)), active },
  });
}

/**
 * Approves a rep's request: creates the customer from `values` (the draft, as
 * the approver edited it) and marks the request approved, in one batch. The
 * rules only allow the update while the request is still pending, so a request
 * someone else already handled makes the whole batch fail.
 */
export async function approveRequest(params: {
  companyId: string;
  actor: AuditActor;
  request: CustomerRequest;
  values: CustomerFormValues;
}): Promise<string> {
  const { companyId, actor, request, values } = params;
  const next = toStoredFields(values);
  await assertUniqueCode(companyId, request.distributorId, next.code, null);

  const ref = doc(customersRef(companyId));
  const batch = writeBatch(db);
  batch.set(ref, newCustomerData(next, request.distributorId, actor));
  batch.update(doc(db, 'companies', companyId, 'customerRequests', request.id), {
    status: 'approved',
    customerId: ref.id,
    reviewedBy: actor.uid,
    reviewedAt: serverTimestamp(),
  });
  addAuditEntry(batch, companyId, actor, {
    what: 'customer.create',
    old: {},
    new: createdValues(next).new,
    extra: { ...auditExtra(ref.id, request.distributorId, 'request'), requestId: request.id },
  });
  await batch.commit();
  return ref.id;
}

/** Rejects a request with a reason the rep can see. No customer is created. */
export async function rejectRequest(params: {
  companyId: string;
  actor: AuditActor;
  request: CustomerRequest;
  reason: string;
}): Promise<void> {
  const { companyId, actor, request, reason } = params;
  const batch = writeBatch(db);
  batch.update(doc(db, 'companies', companyId, 'customerRequests', request.id), {
    status: 'rejected',
    rejectReason: reason.trim(),
    reviewedBy: actor.uid,
    reviewedAt: serverTimestamp(),
  });
  addAuditEntry(batch, companyId, actor, {
    what: 'customerRequest.reject',
    old: { status: 'pending_approval' },
    new: { status: 'rejected', reason: reason.trim() },
    extra: { requestId: request.id, distributorId: request.distributorId },
  });
  await batch.commit();
}

function addOpeningBalance(
  batch: WriteBatch,
  companyId: string,
  actor: AuditActor,
  customerRef: DocumentReference,
  distributorId: string,
  amount: number,
  date: string,
  note: string,
): void {
  batch.set(doc(adjustmentsRef(companyId)), {
    type: 'opening',
    customerId: customerRef.id,
    distributorId,
    amount,
    date,
    note,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
  });
}

/**
 * Records a customer's opening balance as a balanceAdjustments document of type
 * 'opening' (never a payment). `amount` is integer cents the customer owes. A
 * customer has at most one; a second throws OpeningExistsError. The balance
 * itself is worked out by Cloud Functions from these documents.
 */
export async function saveOpeningBalance(params: {
  companyId: string;
  actor: AuditActor;
  customer: Customer;
  amount: number;
  date: string;
  note: string;
}): Promise<void> {
  const { companyId, actor, customer, amount, date, note } = params;
  const existing = await getDocsFromServer(
    query(
      adjustmentsRef(companyId),
      where('distributorId', '==', customer.distributorId),
      where('customerId', '==', customer.id),
      where('type', '==', 'opening'),
      limit(1),
    ),
  );
  if (!existing.empty) throw new OpeningExistsError();

  const batch = writeBatch(db);
  addOpeningBalance(
    batch,
    companyId,
    actor,
    doc(customersRef(companyId), customer.id),
    customer.distributorId,
    amount,
    date,
    note.trim() === '' ? 'Opening balance' : note.trim(),
  );
  addAuditEntry(batch, companyId, actor, {
    what: 'customer.opening',
    old: {},
    new: { amount, date },
    extra: auditExtra(customer.id, customer.distributorId),
  });
  await batch.commit();
}

/**
 * Merges `drop` into `keep`: the kept customer gets a "merged from" note and the
 * duplicate is deactivated and points at it. Nothing historical is re-pointed
 * and nothing is deleted. Throws MergeNotAllowedError when checkMerge refuses.
 */
export async function mergeCustomers(params: {
  companyId: string;
  actor: AuditActor;
  keep: Customer;
  drop: Customer;
}): Promise<void> {
  const { companyId, actor, keep, drop } = params;
  const check = checkMerge(keep, drop);
  if (!check.ok) throw new MergeNotAllowedError(check.problem);

  const batch = writeBatch(db);
  batch.update(doc(customersRef(companyId), keep.id), {
    mergedFrom: arrayUnion(mergedNote(drop, todayColombo())),
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  });
  batch.update(doc(customersRef(companyId), drop.id), {
    active: false,
    mergedInto: keep.id,
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  });
  addAuditEntry(batch, companyId, actor, {
    what: 'customer.merge',
    old: { customerId: drop.id, code: drop.code, active: true },
    new: { customerId: keep.id, code: keep.code, active: false },
    extra: { ...auditExtra(keep.id, keep.distributorId), mergedId: drop.id },
  });
  await batch.commit();
}

export type ImportResult = { created: number; updated: number; openings: number };

function writeImportRow(
  batch: WriteBatch,
  companyId: string,
  actor: AuditActor,
  distributorId: string,
  row: ImportPlanRow,
  existing: ReadonlyMap<string, Customer>,
): void {
  if (!row.values) return;
  const next = toStoredFields(row.values);
  const current = row.existingId ? existing.get(row.existingId) : undefined;
  const ref = current ? doc(customersRef(companyId), current.id) : doc(customersRef(companyId));

  if (current) {
    const changes = storedChanges(storedFieldsOf(current), next);
    batch.update(ref, { ...next, updatedAt: serverTimestamp(), updatedBy: actor.uid });
    addAuditEntry(batch, companyId, actor, {
      what: 'customer.update',
      old: changes.old,
      new:
        row.openingBalance === null
          ? changes.new
          : { ...changes.new, openingBalance: row.openingBalance },
      extra: auditExtra(ref.id, distributorId, 'import'),
    });
  } else {
    batch.set(ref, newCustomerData(next, distributorId, actor));
    addAuditEntry(batch, companyId, actor, {
      what: 'customer.create',
      old: {},
      new:
        row.openingBalance === null
          ? createdValues(next).new
          : { ...createdValues(next).new, openingBalance: row.openingBalance },
      extra: auditExtra(ref.id, distributorId, 'import'),
    });
  }
  if (row.openingBalance !== null) {
    addOpeningBalance(
      batch,
      companyId,
      actor,
      ref,
      distributorId,
      row.openingBalance,
      todayColombo(),
      'Opening balance (import)',
    );
  }
}

/**
 * Commits the create and update rows of an import in batches of at most 400
 * writes (a row is two writes, or three with an opening balance). Before
 * writing, the plan is rebuilt from `loadContext` (fresh server data); if any row
 * would now do something different from the preview, nothing is written
 * (StaleImportError). A failure after the first batch throws PartialWriteError;
 * saved batches stay saved, and running the same file again finishes the job
 * because rows match by code.
 */
export async function importCustomers(params: {
  companyId: string;
  actor: AuditActor;
  distributorId: string;
  rows: readonly ImportRow[];
  previewed: readonly ImportPlanRow[];
  loadContext: () => Promise<ImportContext>;
  onProgress?: (progress: Progress) => void;
}): Promise<ImportResult> {
  const { companyId, actor, distributorId, rows, previewed, loadContext, onProgress } = params;

  const context = await loadContext();
  const replanned = planImport(rows, context);
  const stale = previewed.some((row) => {
    const now = replanned.rows.find((candidate) => candidate.rowNumber === row.rowNumber);
    return !now || now.action !== row.action || now.existingId !== row.existingId;
  });
  if (stale) throw new StaleImportError();

  const todo = committableRows(replanned);
  const existing = new Map(context.existing.map((item) => [item.id, item]));
  await commitInChunks({
    items: todo,
    writesOf: writesForRow,
    write: (batch, row) => writeImportRow(batch, companyId, actor, distributorId, row, existing),
    onProgress,
  });

  return {
    created: todo.filter((row) => row.action === 'create').length,
    updated: todo.filter((row) => row.action === 'update').length,
    openings: todo.filter((row) => row.openingBalance !== null).length,
  };
}
