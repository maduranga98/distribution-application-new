import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { logTrigger } from '../observe/log';
import { applyMovement } from './applyMovement';

/**
 * Applies every new stock movement to the balances. Retried on failure; the
 * processed marker written by applyMovement makes a retry harmless.
 */
export const onStockMovementCreated = onDocumentCreated(
  { document: 'companies/{companyId}/stockMovements/{movementId}', retry: true },
  async (event) => {
    const result = await applyMovement(event.params.companyId, event.params.movementId);
    logTrigger('onStockMovementCreated', event.params, result.status);
  },
);
