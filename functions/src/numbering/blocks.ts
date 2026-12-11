/** Invoice numbers are handed to rep devices in blocks of this many numbers. */
export const BLOCK_SIZE = 300;

/** Invoice numbers have six digits (INV-ABC-000123), so none may pass this. */
export const MAX_INVOICE_SEQUENCE = 999_999;

/** The invoice field that holds the number's sequence (123 in INV-ABC-000123). */
export const INVOICE_SEQUENCE_FIELD = 'invoiceSeq';

export type BlockRange = { start: number; end: number };

/**
 * The block after `lastEnd` (0 when the rep has none yet): the next
 * BLOCK_SIZE numbers, counting from 1. Throws RangeError when the rep has
 * used every six-digit number.
 */
export function nextBlockRange(lastEnd: number): BlockRange {
  if (!Number.isSafeInteger(lastEnd) || lastEnd < 0) {
    throw new RangeError('lastEnd must be a non-negative integer');
  }
  const start = lastEnd + 1;
  const end = lastEnd + BLOCK_SIZE;
  if (end > MAX_INVOICE_SEQUENCE) throw new RangeError('No invoice numbers left for this rep');
  return { start, end };
}

/** Whether two inclusive ranges share a number. */
export function rangesOverlap(a: BlockRange, b: BlockRange): boolean {
  return a.start <= b.end && b.start <= a.end;
}
