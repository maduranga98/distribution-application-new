import { formatDate } from '../../lib/dates';

/** A date for display, or a dash when it is not known yet. */
export function formatWhen(date: Date | null): string {
  return date ? formatDate(date) : '—';
}
