import {
  collection,
  doc,
  getDocsFromServer,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  auditNoun,
  catalogNameSchema,
  findNameConflict,
  parseCatalogItem,
  type CatalogItem,
  type CatalogKind,
} from '../lib/catalog';
import { addAuditEntry, type AuditActor } from './audit';

/** Another item in the list already has this name. */
export class DuplicateNameError extends Error {
  constructor() {
    super('Duplicate name');
    this.name = 'DuplicateNameError';
  }
}

/** The name is empty or too long. */
export class InvalidNameError extends Error {
  constructor() {
    super('Invalid name');
    this.name = 'InvalidNameError';
  }
}

function catalogRef(companyId: string, kind: CatalogKind) {
  return collection(db, 'companies', companyId, kind);
}

function cleanName(name: string): string {
  const parsed = catalogNameSchema.safeParse(name);
  if (!parsed.success) throw new InvalidNameError();
  return parsed.data;
}

async function assertNameFree(
  companyId: string,
  kind: CatalogKind,
  name: string,
  selfId: string | null,
): Promise<void> {
  const snapshot = await getDocsFromServer(catalogRef(companyId, kind));
  const items = snapshot.docs.map((item) => parseCatalogItem(item.id, item.data()));
  if (findNameConflict(name, items, selfId)) throw new DuplicateNameError();
}

/** Creates a category or brand and returns its id. Throws DuplicateNameError or InvalidNameError. */
export async function createCatalogItem(params: {
  companyId: string;
  actor: AuditActor;
  kind: CatalogKind;
  name: string;
}): Promise<string> {
  const { companyId, actor, kind } = params;
  const name = cleanName(params.name);
  await assertNameFree(companyId, kind, name, null);
  const noun = auditNoun(kind);
  const ref = doc(catalogRef(companyId, kind));
  const batch = writeBatch(db);
  batch.set(ref, {
    name,
    active: true,
    createdAt: serverTimestamp(),
    createdBy: actor.uid,
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  });
  addAuditEntry(batch, companyId, actor, {
    what: `${noun}.create`,
    old: {},
    new: { name, active: true },
    extra: { [`${noun}Id`]: ref.id },
  });
  await batch.commit();
  return ref.id;
}

/** Renames an item. Throws DuplicateNameError or InvalidNameError. */
export async function renameCatalogItem(params: {
  companyId: string;
  actor: AuditActor;
  kind: CatalogKind;
  item: CatalogItem;
  name: string;
}): Promise<void> {
  const { companyId, actor, kind, item } = params;
  const name = cleanName(params.name);
  if (name === item.name) return;
  await assertNameFree(companyId, kind, name, item.id);
  const noun = auditNoun(kind);
  const batch = writeBatch(db);
  batch.update(doc(catalogRef(companyId, kind), item.id), {
    name,
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  });
  addAuditEntry(batch, companyId, actor, {
    what: `${noun}.update`,
    old: { name: item.name },
    new: { name },
    extra: { [`${noun}Id`]: item.id },
  });
  await batch.commit();
}

/** Deactivates or reactivates an item. Products that use it keep it. */
export async function setCatalogItemActive(params: {
  companyId: string;
  actor: AuditActor;
  kind: CatalogKind;
  item: CatalogItem;
  active: boolean;
}): Promise<void> {
  const { companyId, actor, kind, item, active } = params;
  if (item.active === active) return;
  const noun = auditNoun(kind);
  const batch = writeBatch(db);
  batch.update(doc(catalogRef(companyId, kind), item.id), {
    active,
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  });
  addAuditEntry(batch, companyId, actor, {
    what: `${noun}.${active ? 'reactivate' : 'deactivate'}`,
    old: { active: item.active },
    new: { active },
    extra: { [`${noun}Id`]: item.id },
  });
  await batch.commit();
}
