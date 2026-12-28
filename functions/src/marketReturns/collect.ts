import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { adminDb } from '../admin';
import { logTrigger } from '../observe/log';
import { customerLocation, returnsLocation } from '../stock/locations';
import { readLines } from './model';

/**
 * Puts the goods of a new market return into the distributor's returns area,
 * from the shop they were collected at. They are never sellable there; the
 * inspection decides what happens to them next. Runs once per return.
 */

export type CollectStatus = 'created' | 'duplicate' | 'invalid' | 'missing';

export async function collectMarketReturn(
  companyId: string,
  returnId: string,
  db: Firestore = adminDb(),
): Promise<CollectStatus> {
  const companyRef = db.doc(`companies/${companyId}`);
  const returnRef = companyRef.collection('marketReturns').doc(returnId);
  const markerRef = companyRef.collection('stockProcessed').doc(`marketReturn_${returnId}`);

  return db.runTransaction(async (tx): Promise<CollectStatus> => {
    const [marker, snap] = await Promise.all([tx.get(markerRef), tx.get(returnRef)]);
    if (marker.exists) return 'duplicate';
    if (!snap.exists) return 'missing';

    const lines = readLines(snap.get('lines'));
    const distributorId: unknown = snap.get('distributorId');
    const customerId: unknown = snap.get('customerId');
    if (
      lines === null ||
      typeof distributorId !== 'string' ||
      typeof customerId !== 'string' ||
      distributorId === '' ||
      customerId === ''
    ) {
      return 'invalid';
    }

    const raw: unknown = snap.get('createdAt');
    const createdAt = raw instanceof Timestamp ? raw : FieldValue.serverTimestamp();
    for (const [index, line] of lines.entries()) {
      tx.create(companyRef.collection('stockMovements').doc(`mr_${returnId}_${index}_collect`), {
        type: 'return',
        productId: line.productId,
        qty: line.qty,
        fromLocation: customerLocation(customerId),
        toLocation: returnsLocation(distributorId),
        refType: 'marketReturn',
        refId: returnId,
        refNo: returnId,
        note: '',
        createdBy: (snap.get('repId') as unknown) ?? 'system',
        distributorId,
        createdAt,
      });
    }
    tx.create(markerRef, {
      status: 'applied',
      kind: 'marketReturn',
      movements: lines.length,
      at: FieldValue.serverTimestamp(),
    });
    return 'created';
  });
}

export const onMarketReturnCreated = onDocumentCreated(
  { document: 'companies/{companyId}/marketReturns/{returnId}', retry: true },
  async (event) => {
    const { companyId, returnId } = event.params;
    const status = await collectMarketReturn(companyId, returnId);
    logTrigger('onMarketReturnCreated', event.params, status);
  },
);
