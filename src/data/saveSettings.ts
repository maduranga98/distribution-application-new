import { collection, doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import type { Role } from '../lib/access';
import {
  SECTION_SCHEMAS,
  buildUpdate,
  diffValues,
  type Scalar,
  type SectionValues,
  type SettingsSection,
} from '../lib/settings';

export type SettingsActor = {
  uid: string;
  email: string | null;
  displayName: string | null;
  role: Role;
};

export type SaveResult<S extends SettingsSection> = {
  /** The validated, normalised values that were written. */
  saved: SectionValues[S];
  /** False when nothing differed from `previous`, so nothing was written. */
  changed: boolean;
};

/**
 * Writes one settings tab with a single validated update, together with one
 * create-only audit entry (who, what, old, new) in the same atomic batch.
 * Throws a ZodError if the values do not pass the tab's schema.
 */
export async function saveSettingsSection<S extends SettingsSection>(params: {
  companyId: string;
  actor: SettingsActor;
  section: S;
  previous: SectionValues[S];
  values: SectionValues[S];
}): Promise<SaveResult<S>> {
  const { companyId, actor, section, previous, values } = params;
  const saved = SECTION_SCHEMAS[section].parse(values);
  const changes = diffValues(toScalars(previous), toScalars(saved));
  if (Object.keys(changes.new).length === 0) return { saved, changed: false };

  const companyRef = doc(db, 'companies', companyId);
  const batch = writeBatch(db);
  batch.update(companyRef, buildUpdate(toScalars(saved)));
  batch.set(doc(collection(companyRef, 'auditLog')), {
    at: serverTimestamp(),
    what: `settings.${section}`,
    who: {
      uid: actor.uid,
      email: actor.email ?? '',
      name: actor.displayName ?? '',
      role: actor.role,
    },
    old: changes.old,
    new: changes.new,
  });
  await batch.commit();
  return { saved, changed: true };
}

function toScalars(values: object): Record<string, Scalar> {
  const result: Record<string, Scalar> = {};
  for (const [key, value] of Object.entries(values)) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      result[key] = value;
    }
  }
  return result;
}
