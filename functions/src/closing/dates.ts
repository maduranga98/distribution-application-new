/**
 * Calendar days in Asia/Colombo (UTC+05:30, no daylight saving), as 'YYYY-MM-DD'
 * strings. Mirrors the helpers in src/lib/dates.ts that the functions need.
 */

const OFFSET = '+05:30';
const DAY_MS = 86_400_000;
const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

const ymdFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Colombo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Whether the value is a real calendar date written YYYY-MM-DD. */
export function isDateString(value: unknown): value is string {
  if (typeof value !== 'string') return false;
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

/** The Colombo date of an instant. */
export function colomboDate(instant: Date = new Date()): string {
  return ymdFormat.format(instant);
}

/** The half-open range [start, end) of instants that fall on a Colombo date. */
export function dayRange(date: string): { start: Date; end: Date } {
  if (!isDateString(date)) throw new RangeError(`Invalid date: ${date}`);
  const start = new Date(`${date}T00:00:00.000${OFFSET}`);
  return { start, end: new Date(start.getTime() + DAY_MS) };
}

/** The day before a Colombo date. */
export function previousDate(date: string): string {
  return colomboDate(new Date(dayRange(date).start.getTime() - DAY_MS));
}
