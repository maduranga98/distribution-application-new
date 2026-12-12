import { formatDate, formatDateTime } from '../../lib/dates';

/** A date for tables; blank while the server time is not there yet. */
export function dateText(value: Date | null): string {
  return value ? formatDate(value) : '';
}

export function dateTimeText(value: Date | null): string {
  return value ? formatDateTime(value) : '';
}

/** A count for tables; a dash until the first count has been written. */
export function countText(value: number | null): string {
  return value === null ? '–' : String(value);
}
