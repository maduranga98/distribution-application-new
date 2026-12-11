/**
 * Stores: where a company keeps stock. Types, validation, reading documents,
 * duplicate detection and list helpers.
 *
 * A store's stock location is `store_{id}` (see stockLocations.ts). A store is
 * never deleted; it is deactivated, and only once it holds no stock.
 */

import { z } from 'zod';
import { isRecord, readBool, readDate, readText } from './readers';

const CODE_PATTERN = /^[A-Z0-9][A-Z0-9._/-]{0,19}$/;

export const storeSchema = z.object({
  name: z
    .string({ error: 'stores.error.required' })
    .trim()
    .min(1, { error: 'stores.error.required' })
    .max(120, { error: 'stores.error.tooLong' }),
  code: z
    .string({ error: 'stores.error.required' })
    .trim()
    .toUpperCase()
    .regex(CODE_PATTERN, { error: 'stores.error.code' }),
  address: z.string({ error: 'stores.error.required' }).trim().max(300, {
    error: 'stores.error.tooLong',
  }),
  /** The uid of the user who manages the store; empty for none. */
  managerUid: z.string({ error: 'stores.error.required' }),
  active: z.boolean(),
});

export type StoreFormValues = z.infer<typeof storeSchema>;

export function emptyStoreValues(): StoreFormValues {
  return { name: '', code: '', address: '', managerUid: '', active: true };
}

export type Store = StoreFormValues & {
  id: string;
  /** Display name of the manager, kept on the store so every role can show it. */
  managerName: string;
  /** 'self' for the store of a direct-mode company; empty otherwise. */
  distributorId: string;
  /** The store created with the company. It cannot be deactivated. */
  isDefault: boolean;
  createdAt: Date | null;
};

export function parseStore(id: string, raw: unknown): Store {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    name: readText(data, 'name'),
    code: readText(data, 'code'),
    address: readText(data, 'address'),
    managerUid: readText(data, 'managerUid'),
    managerName: readText(data, 'managerName'),
    distributorId: readText(data, 'distributorId'),
    isDefault: readBool(data, 'isDefault', false),
    active: readBool(data, 'active', true),
    createdAt: readDate(data, 'createdAt'),
  };
}

export function toStoreFormValues(store: Store): StoreFormValues {
  return {
    name: store.name,
    code: store.code,
    address: store.address,
    managerUid: store.managerUid,
    active: store.active,
  };
}

/** The values as stored: trimmed, with the code in upper case. */
export function toStoredStore(values: StoreFormValues): StoreFormValues {
  return {
    name: values.name.trim(),
    code: values.code.trim().toUpperCase(),
    address: values.address.trim(),
    managerUid: values.managerUid,
    active: values.active,
  };
}

export type StoreConflicts = { code: Store | null; name: Store | null };

/** Another store with the same code or name (ignoring case). `selfId` is the store being edited. */
export function findStoreConflicts(
  fields: { code: string; name: string },
  others: readonly Store[],
  selfId: string | null,
): StoreConflicts {
  const code = fields.code.trim().toUpperCase();
  const name = fields.name.trim().toLowerCase();
  return {
    code: others.find((item) => item.id !== selfId && item.code.toUpperCase() === code) ?? null,
    name: others.find((item) => item.id !== selfId && item.name.toLowerCase() === name) ?? null,
  };
}

export type StoreStatusFilter = 'all' | 'active' | 'inactive';

export function filterStores(stores: readonly Store[], status: StoreStatusFilter): Store[] {
  return stores.filter((store) => status === 'all' || store.active === (status === 'active'));
}

/** Active stores first, then by name. */
export function sortStores(stores: readonly Store[]): Store[] {
  return [...stores].sort(
    (a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name),
  );
}

/** The stores a stock form may offer: the active ones, plus `keepId` even if inactive. */
export function selectableStores(stores: readonly Store[], keepId = ''): Store[] {
  return sortStores(stores.filter((store) => store.active || store.id === keepId));
}

/** Why a store cannot be deactivated, or null when it can. */
export type DeactivateBlocker = 'default' | 'hasStock';

export function deactivateBlocker(
  store: Store,
  stockQuantities: readonly number[],
): DeactivateBlocker | null {
  if (store.isDefault) return 'default';
  return stockQuantities.some((qty) => qty !== 0) ? 'hasStock' : null;
}
