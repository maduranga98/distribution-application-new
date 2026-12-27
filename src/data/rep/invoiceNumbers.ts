import { useSyncExternalStore } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../../firebase';
import {
  LOW_NUMBERS,
  addRange,
  parsePool,
  remainingNumbers,
  takeNumber,
  type NumberPool,
  type NumberRange,
} from '../../lib/repNumbers';
import type { RepIdentity } from '../../lib/repDocs';

const poolKey = (rep: RepIdentity) => `rep.numbers.${rep.companyId}.${rep.uid}`;
const DEVICE_KEY = 'rep.deviceId';

export function deviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

export function readPool(rep: RepIdentity): NumberPool {
  return parsePool(localStorage.getItem(poolKey(rep)));
}

const listeners = new Set<() => void>();

function writePool(rep: RepIdentity, pool: NumberPool): void {
  localStorage.setItem(poolKey(rep), JSON.stringify(pool));
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** How many numbers the device has left, live. */
export function useNumbersLeft(rep: RepIdentity): number {
  return useSyncExternalStore(subscribe, () => remainingNumbers(readPool(rep)));
}

let reserving: Promise<void> | null = null;

/** Reserves another block when numbers run low. Needs a connection. */
export function topUpNumbers(rep: RepIdentity): Promise<void> {
  if (remainingNumbers(readPool(rep)) >= LOW_NUMBERS) return Promise.resolve();
  reserving ??= httpsCallable<{ deviceId: string }, NumberRange>(
    functions,
    'reserveInvoiceBlock',
  )({ deviceId: deviceId() })
    .then((result) => writePool(rep, addRange(readPool(rep), result.data)))
    .finally(() => {
      reserving = null;
    });
  return reserving;
}

/**
 * Uses the next number. It is saved as used before the invoice is written, so a
 * crash can skip a number but never repeat one. Null when the device has none.
 */
export function claimNumber(rep: RepIdentity): number | null {
  const next = takeNumber(readPool(rep));
  if (!next) return null;
  writePool(rep, next.pool);
  return next.seq;
}
