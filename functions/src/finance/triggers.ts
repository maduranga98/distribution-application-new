import { onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions/v2';
import { applyAdjustment, applyInvoice, applyPayment, reversePayment } from './apply';
import { isPaymentStatus } from './model';
import { takesBack } from './plan';

/**
 * The finance triggers. Each is retried on failure (retry: true); the processed
 * marker written with the effect makes a retry, or a duplicate event, harmless.
 */

/** A new payment lowers the party's balance and the invoices it pays. */
export const onPaymentCreated = onDocumentCreated(
  { document: 'companies/{companyId}/payments/{paymentId}', retry: true },
  async (event) => {
    const { companyId, paymentId } = event.params;
    const outcome = await applyPayment(companyId, paymentId);
    if (outcome.status === 'rejected') {
      logger.warn('Payment rejected', { companyId, paymentId, reason: outcome.reason });
    }
  },
);

/**
 * A new sale or return invoice from a rep changes the customer's balance and
 * starts the invoice's paid and due amounts. (Named apart from the stock
 * function onInvoiceCreated, which turns the same invoices into stock moves.)
 */
export const onInvoiceCreatedBalance = onDocumentCreated(
  { document: 'companies/{companyId}/invoices/{invoiceId}', retry: true },
  async (event) => {
    const { companyId, invoiceId } = event.params;
    const outcome = await applyInvoice(companyId, invoiceId);
    if (outcome.status === 'rejected') {
      logger.warn('Invoice rejected', { companyId, invoiceId, reason: outcome.reason });
    }
  },
);

/** A payment that becomes bounced or cancelled is taken back off the balance, once. */
export const onPaymentStatusChanged = onDocumentUpdated(
  { document: 'companies/{companyId}/payments/{paymentId}', retry: true },
  async (event) => {
    const before: unknown = event.data?.before.get('status');
    const after: unknown = event.data?.after.get('status');
    if (before === after || !isPaymentStatus(after) || !takesBack(after)) return;
    const { companyId, paymentId } = event.params;
    await reversePayment(companyId, paymentId);
  },
);

/** An opening or manual adjustment is applied to the party's balance, and audited. */
export const onBalanceAdjustmentCreated = onDocumentCreated(
  { document: 'companies/{companyId}/balanceAdjustments/{adjustmentId}', retry: true },
  async (event) => {
    const { companyId, adjustmentId } = event.params;
    const outcome = await applyAdjustment(companyId, adjustmentId);
    if (outcome.status === 'rejected') {
      logger.warn('Adjustment rejected', { companyId, adjustmentId, reason: outcome.reason });
    }
  },
);
