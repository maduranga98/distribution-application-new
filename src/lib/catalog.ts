/**
 * Categories and brands: two simple managed lists with the same shape.
 * Products reference them by id; an item is deactivated, never deleted.
 */

import { z } from 'zod';
import { isRecord, readBool, readText } from './readers';

export const CATALOG_KINDS = ['categories', 'brands'] as const;
export type CatalogKind = (typeof CATALOG_KINDS)[number];

export const CATALOG_NAME_MAX = 60;

export type CatalogItem = { id: string; name: string; active: boolean };

export const catalogNameSchema = z
  .string({ error: 'products.error.required' })
  .trim()
  .min(1, { error: 'products.error.required' })
  .max(CATALOG_NAME_MAX, { error: 'products.error.tooLong' });

export function parseCatalogItem(id: string, raw: unknown): CatalogItem {
  const data = isRecord(raw) ? raw : {};
  return { id, name: readText(data, 'name'), active: readBool(data, 'active', true) };
}

/** A name compared without case or surrounding space. */
export function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

/** Another item that already has this name. `selfId` is the item being renamed. */
export function findNameConflict(
  name: string,
  items: readonly CatalogItem[],
  selfId: string | null,
): CatalogItem | null {
  const key = nameKey(name);
  return items.find((item) => item.id !== selfId && nameKey(item.name) === key) ?? null;
}

export function sortCatalog(items: readonly CatalogItem[]): CatalogItem[] {
  return [...items].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The items a product's select may offer: every active item, plus the one the
 * product already uses even if it has since been deactivated.
 */
export function selectableItems(items: readonly CatalogItem[], currentId: string): CatalogItem[] {
  return sortCatalog(items.filter((item) => item.active || item.id === currentId));
}

/** id -> name, for showing names in lists. */
export function nameLookup(items: readonly CatalogItem[]): ReadonlyMap<string, string> {
  return new Map(items.map((item) => [item.id, item.name]));
}

/** The audit action prefix of a kind: 'category' or 'brand'. */
export function auditNoun(kind: CatalogKind): 'category' | 'brand' {
  return kind === 'categories' ? 'category' : 'brand';
}
