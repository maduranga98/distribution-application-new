/** Tolerant readers for Firestore data of unknown shape. */

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readText(source: Record<string, unknown>, key: string): string {
  const value = source[key];
  return typeof value === 'string' ? value : '';
}

/** A safe integer, or `fallback` when the field is missing or not an integer. */
export function readInt(source: Record<string, unknown>, key: string, fallback = 0): number {
  const value = source[key];
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : fallback;
}

export function readBool(source: Record<string, unknown>, key: string, fallback: boolean): boolean {
  const value = source[key];
  return typeof value === 'boolean' ? value : fallback;
}

/** A Firestore Timestamp (or Date) as a Date; null when missing, pending or malformed. */
export function readDate(source: Record<string, unknown>, key: string): Date | null {
  const value = source[key];
  if (value instanceof Date) return value;
  if (isRecord(value) && typeof value.toDate === 'function') {
    const date: unknown = (value.toDate as () => unknown).call(value);
    return date instanceof Date && !Number.isNaN(date.getTime()) ? date : null;
  }
  return null;
}
