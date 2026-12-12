import type { DocumentReference, DocumentSnapshot, Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import type { Caller } from '../auth/policy';
import type { ParsedLocation } from './locations';

/** Reads one document: a transaction's `get`, or a plain `ref.get()`. */
export type DocReader = (ref: DocumentReference) => Promise<DocumentSnapshot>;

export const plainReader: DocReader = (ref) => ref.get();

/** The roles that count and adjust stock from the dashboard: not store, not rep. */
const STOCK_OPERATORS = ['owner', 'manager', 'distributor'] as const;

export function isStaffRole(role: Caller['role']): boolean {
  return role === 'owner' || role === 'manager';
}

/** Throws unless the caller is an owner, a manager or a distributor with a distributor id. */
export function requireStockOperator(caller: Caller): void {
  if (!(STOCK_OPERATORS as readonly string[]).includes(caller.role)) {
    throw new HttpsError('permission-denied', 'Your role cannot do this.');
  }
  if (caller.role === 'distributor' && caller.distributorId === null) {
    throw new HttpsError('permission-denied', 'Your account is not linked to a distributor.');
  }
}

/** Throws unless the caller is an owner or a manager. */
export function requireStaff(caller: Caller): void {
  if (!isStaffRole(caller.role)) {
    throw new HttpsError('permission-denied', 'Only an owner or a manager can do this.');
  }
}

/** May this caller act on a document of `distributorId`? Staff may on any, a distributor on its own. */
export function mayActFor(caller: Caller, distributorId: string): boolean {
  return (
    isStaffRole(caller.role) ||
    (caller.role === 'distributor' && caller.distributorId === distributorId)
  );
}

/**
 * The distributor a stock location belongs to: null for a store, the id in
 * dist_ and ret_ locations, and the vehicle's distributor for a vehicle (read
 * from the vehicle, because the rules cannot look it up). Throws
 * failed-precondition for a location that cannot be counted or adjusted.
 */
export async function locationOwner(
  read: DocReader,
  db: Firestore,
  companyId: string,
  location: ParsedLocation,
): Promise<string | null> {
  switch (location.kind) {
    case 'store':
      return null;
    case 'distributor':
    case 'returns':
      return location.id;
    case 'vehicle': {
      const vehicle = await read(db.doc(`companies/${companyId}/vehicles/${location.id}`));
      const owner: unknown = vehicle.get('distributorId');
      if (!vehicle.exists || typeof owner !== 'string' || owner === '') {
        throw new HttpsError(
          'failed-precondition',
          'That vehicle does not belong to a distributor.',
        );
      }
      return owner;
    }
    default:
      throw new HttpsError(
        'failed-precondition',
        'Choose a store, warehouse, vehicle or returns area.',
      );
  }
}
