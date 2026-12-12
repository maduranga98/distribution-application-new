import { DocumentReference, GeoPoint, Timestamp } from 'firebase-admin/firestore';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/**
 * Turns Firestore values into plain JSON: timestamps become ISO strings,
 * references their path, geo points {latitude, longitude} and bytes base64.
 * Used by the support reader and the data export.
 */
export function toJson(value: unknown): Json {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (value instanceof GeoPoint) return { latitude: value.latitude, longitude: value.longitude };
  if (value instanceof DocumentReference) return value.path;
  if (value instanceof Uint8Array) return Buffer.from(value).toString('base64');
  if (Array.isArray(value)) return value.map((item) => toJson(item));
  if (typeof value === 'object') {
    const out: { [key: string]: Json } = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = toJson(item);
    }
    return out;
  }
  return null;
}
