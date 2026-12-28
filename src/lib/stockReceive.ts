/** Adding stock that has arrived: several products into one place at once. */

import { z } from 'zod';
import { REASON_MAX, type ManualMovement } from './stock';
import { parseLocation } from './stockLocations';

/** Most lines in one entry; kept within a single write batch so it saves all or nothing. */
export const MAX_RECEIVE_LINES = 200;

const MAX_QUANTITY = 1_000_000_000;

export const receiveStockSchema = z.object({
  location: z.string().refine(
    (value) => {
      const kind = parseLocation(value)?.kind;
      return kind === 'store' || kind === 'distributor';
    },
    { error: 'stock.error.location' },
  ),
  note: z
    .string()
    .trim()
    .min(1, { error: 'stock.error.reason' })
    .max(REASON_MAX, { error: 'stock.error.reasonLong' }),
  lines: z
    .array(
      z.object({
        productId: z.string().min(1, { error: 'stock.error.product' }),
        /** In base units. */
        qty: z
          .number({ error: 'stock.error.quantity' })
          .int({ error: 'stock.error.quantity' })
          .min(1, { error: 'stock.error.quantity' })
          .max(MAX_QUANTITY, { error: 'stock.error.quantity' }),
      }),
    )
    .min(1, { error: 'stock.add.error.noLines' })
    .max(MAX_RECEIVE_LINES, { error: 'stock.add.error.tooMany' }),
});

export type ReceiveStockValues = z.infer<typeof receiveStockSchema>;

/** One incoming 'adjustment' per line. 'opening' stays for the one-time opening figures. */
export function toReceiveMovements(values: ReceiveStockValues): ManualMovement[] {
  return values.lines.map((line) => ({
    type: 'adjustment',
    productId: line.productId,
    qty: line.qty,
    fromLocation: null,
    toLocation: values.location,
    note: values.note.trim(),
  }));
}
