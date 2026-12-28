import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { logTrigger } from '../observe/log';
import { adminDb } from '../admin';
import { MAX_INVOICE_LINES, MAX_QUANTITY } from './limits';
import { customerLocation, distributorLocation } from './locations';

/**
 * The invoice fields the stock functions read:
 *   type            'sale' | 'return'  (other types are ignored)
 *   distributorId   the distributor the invoice belongs to
 *   vehicleId       the rep's vehicle; without one the distributor warehouse is used
 *   customerId      the customer; without one the customer side is outside the system
 *   lines           [{ productId, qty }]  qty in base units
 *   returnLines     on a sale: good stock the shop gave back on the same bill
 *   createdBy, createdAt
 */

export type PlannedMovement = {
  /** Movement document id: inv_{invoiceId}_{line index}, `r{index}` for a returned line. */
  id: string;
  data: {
    type: 'sale' | 'return';
    productId: string;
    qty: number;
    fromLocation: string | null;
    toLocation: string | null;
    refType: 'invoice';
    refId: string;
    /** The invoice's own number, for display. */
    refNo: string;
    note: string;
    createdBy: string;
    distributorId: string | null;
  };
};

export type PlannedError = { id: string; lineIndex: number; message: string };

export type InvoicePlan =
  { kind: 'ignored' } | { kind: 'planned'; movements: PlannedMovement[]; errors: PlannedError[] };

export function invoiceMovementId(invoiceId: string, lineIndex: number | string): string {
  return `inv_${invoiceId}_${lineIndex}`;
}

/** Marker that an invoice has been turned into movements. */
export function invoiceMarkerId(invoiceId: string): string {
  return `invoice_${invoiceId}`;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * Pure: the movements a sale or return invoice produces, one per valid line.
 * A sale moves stock from the vehicle to the customer, a return from the
 * customer back to the vehicle; so do the returned lines on a sale. Invalid lines produce an error entry instead.
 */
export function planInvoiceMovements(invoiceId: string, invoice: unknown): InvoicePlan {
  if (typeof invoice !== 'object' || invoice === null) return { kind: 'ignored' };
  const source = invoice as Record<string, unknown>;
  const type = source.type;
  if (type !== 'sale' && type !== 'return') return { kind: 'ignored' };

  const distributorId = text(source.distributorId);
  const vehicleId = text(source.vehicleId);
  const customerId = text(source.customerId);
  const stockSide = vehicleId ?? (distributorId ? distributorLocation(distributorId) : null);
  const customerSide = customerId ? customerLocation(customerId) : null;
  const createdBy = text(source.createdBy) ?? 'system';
  const lines: unknown[] = Array.isArray(source.lines) ? source.lines : [];
  const returned: unknown[] =
    type === 'sale' && Array.isArray(source.returnLines) ? source.returnLines : [];
  const rows: { line: unknown; key: string; direction: 'sale' | 'return' }[] = [
    ...lines.map((line, index) => ({ line, key: `${index}`, direction: type as 'sale' | 'return' })),
    ...returned.map((line, index) => ({ line, key: `r${index}`, direction: 'return' as const })),
  ];

  const movements: PlannedMovement[] = [];
  const errors: PlannedError[] = [];

  for (const [lineIndex, { line, key, direction }] of rows.entries()) {
    const id = invoiceMovementId(invoiceId, key);
    const row = typeof line === 'object' && line !== null ? (line as Record<string, unknown>) : {};
    const productId = text(row.productId);
    const qty = row.qty;

    let problem: string | null = null;
    if (lineIndex >= MAX_INVOICE_LINES) problem = 'Too many lines on one invoice.';
    else if (stockSide === null) problem = 'The invoice has no vehicle or distributor.';
    else if (productId === null) problem = 'The line has no product.';
    else if (
      typeof qty !== 'number' ||
      !Number.isSafeInteger(qty) ||
      qty < 1 ||
      qty > MAX_QUANTITY
    ) {
      problem = 'The line quantity must be a whole number of at least 1.';
    }
    if (problem !== null || productId === null || typeof qty !== 'number') {
      errors.push({ id, lineIndex, message: problem ?? 'The line is invalid.' });
      continue;
    }

    movements.push({
      id,
      data: {
        type: direction,
        productId,
        qty,
        fromLocation: direction === 'sale' ? stockSide : customerSide,
        toLocation: direction === 'sale' ? customerSide : stockSide,
        refType: 'invoice',
        refId: invoiceId,
        refNo: text(source.number) ?? '',
        note: '',
        createdBy,
        distributorId,
      },
    });
  }
  return { kind: 'planned', movements, errors };
}

/** Movements (up to MAX_INVOICE_LINES) + these errors + the marker stay below 500 writes. */
const MAX_RECORDED_LINE_ERRORS = 90;

export type InvoiceStockResult = {
  status: 'created' | 'duplicate' | 'ignored' | 'missing';
  movements: number;
};

/**
 * Creates the movements of one invoice, once. A marker document written in the
 * same transaction makes a second run (a retried trigger) do nothing, and the
 * movement ids are keyed by the invoice id as a second guard. The movements are
 * then applied to the balances by onStockMovementCreated.
 */
export async function createInvoiceMovements(
  companyId: string,
  invoiceId: string,
  db: Firestore = adminDb(),
): Promise<InvoiceStockResult> {
  if (!companyId || !invoiceId) throw new Error('companyId and invoiceId are required');
  const companyRef = db.doc(`companies/${companyId}`);
  const invoiceRef = companyRef.collection('invoices').doc(invoiceId);
  const markerRef = companyRef.collection('stockProcessed').doc(invoiceMarkerId(invoiceId));

  return db.runTransaction(async (tx): Promise<InvoiceStockResult> => {
    const [marker, invoice] = await Promise.all([tx.get(markerRef), tx.get(invoiceRef)]);
    if (marker.exists) return { status: 'duplicate', movements: 0 };
    if (!invoice.exists) return { status: 'missing', movements: 0 };

    const plan = planInvoiceMovements(invoiceId, invoice.data());
    if (plan.kind === 'ignored') return { status: 'ignored', movements: 0 };

    const raw: unknown = invoice.get('createdAt');
    const createdAt = raw instanceof Timestamp ? raw : FieldValue.serverTimestamp();
    for (const movement of plan.movements) {
      tx.create(companyRef.collection('stockMovements').doc(movement.id), {
        ...movement.data,
        createdAt,
      });
    }
    // Keep the transaction under Firestore's 500-write limit.
    for (const error of plan.errors.slice(0, MAX_RECORDED_LINE_ERRORS)) {
      tx.create(companyRef.collection('stockErrors').doc(error.id), {
        movementId: error.id,
        reason: 'invalid_invoice_line',
        message: error.message,
        refType: 'invoice',
        refId: invoiceId,
        lineIndex: error.lineIndex,
        status: 'open',
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    tx.create(markerRef, {
      status: 'applied',
      kind: 'invoice',
      movements: plan.movements.length,
      at: FieldValue.serverTimestamp(),
    });
    return { status: 'created', movements: plan.movements.length };
  });
}

/** Turns every new sale or return invoice into stock movements. */
export const onInvoiceCreated = onDocumentCreated(
  { document: 'companies/{companyId}/invoices/{invoiceId}', retry: true },
  async (event) => {
    const result = await createInvoiceMovements(event.params.companyId, event.params.invoiceId);
    logTrigger('onInvoiceCreated', event.params, result.status);
  },
);
