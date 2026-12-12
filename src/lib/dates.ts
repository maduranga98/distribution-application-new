/**
 * Date helpers pinned to Asia/Colombo (UTC+05:30, no daylight saving).
 * "Dates" are 'YYYY-MM-DD' strings; instants are ISO strings or Date objects.
 */

export const TIME_ZONE = 'Asia/Colombo';
const OFFSET = '+05:30';
const DAY_MS = 86_400_000;
const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

const ymdFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

const dateTimeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function toDate(value: Date | string): Date {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new RangeError(`Invalid date: ${String(value)}`);
  return date;
}

/** The Colombo calendar date of an instant, as YYYY-MM-DD. */
export function toColomboDate(value: Date | string): string {
  return ymdFormat.format(toDate(value));
}

/** Today's date in Colombo. */
export function todayColombo(now: Date = new Date()): string {
  return toColomboDate(now);
}

export function isDateString(value: string): boolean {
  const match = YMD.exec(value);
  if (!match) return false;
  const [, y, m, d] = match;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return (
    date.getUTCFullYear() === Number(y) &&
    date.getUTCMonth() === Number(m) - 1 &&
    date.getUTCDate() === Number(d)
  );
}

function assertDateString(value: string): void {
  if (!isDateString(value)) throw new RangeError(`Invalid date string: ${value}`);
}

/** The instant a Colombo calendar day starts (00:00:00.000 +05:30). */
export function startOfDayColombo(date: string): Date {
  assertDateString(date);
  return new Date(`${date}T00:00:00.000${OFFSET}`);
}

/** The last instant of a Colombo calendar day (23:59:59.999 +05:30). */
export function endOfDayColombo(date: string): Date {
  assertDateString(date);
  return new Date(`${date}T23:59:59.999${OFFSET}`);
}

/** Adds (or subtracts) whole days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number): string {
  assertDateString(date);
  const base = Date.parse(`${date}T00:00:00.000Z`);
  return new Date(base + days * DAY_MS).toISOString().slice(0, 10);
}

/** First day of the month containing `date`. */
export function startOfMonth(date: string): string {
  assertDateString(date);
  return `${date.slice(0, 7)}-01`;
}

/** Formats an instant or a YYYY-MM-DD date as "11 Dec 2026". */
export function formatDate(value: Date | string): string {
  if (typeof value === 'string' && YMD.test(value)) {
    return dateFormat.format(startOfDayColombo(value));
  }
  return dateFormat.format(toDate(value));
}

const shortFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
});

/** Formats a YYYY-MM-DD date as "11 Dec", for chart axes. */
export function formatShortDate(date: string): string {
  assertDateString(date);
  return shortFormat.format(new Date(`${date}T00:00:00.000Z`));
}

/** Formats an instant as "11 Dec 2026, 14:05" in Colombo time. */
export function formatDateTime(value: Date | string): string {
  return dateTimeFormat.format(toDate(value));
}
