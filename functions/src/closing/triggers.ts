import { onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { computeExpected, logExpected } from './expected';

/**
 * A new closing gets its expected figures and differences. Retried on failure;
 * computeExpected is safe to repeat.
 */
export const onDayClosingCreated = onDocumentCreated(
  { document: 'companies/{companyId}/dayClosings/{closingId}', retry: true },
  async (event) => {
    const { companyId, closingId } = event.params;
    logExpected(companyId, closingId, await computeExpected(companyId, closingId));
  },
);

/** A rejected closing the rep resubmits (a higher version) gets its figures counted again. */
export const onDayClosingResubmitted = onDocumentUpdated(
  { document: 'companies/{companyId}/dayClosings/{closingId}', retry: true },
  async (event) => {
    const before: unknown = event.data?.before.get('version');
    const after: unknown = event.data?.after.get('version');
    if (typeof after !== 'number' || after === before) return;
    if (event.data?.after.get('status') !== 'submitted') return;
    const { companyId, closingId } = event.params;
    logExpected(companyId, closingId, await computeExpected(companyId, closingId));
  },
);
