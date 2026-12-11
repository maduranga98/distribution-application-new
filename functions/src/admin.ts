import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

function ensureApp(): void {
  if (getApps().length === 0) initializeApp();
}

/** Admin Auth, initialising the default app on first use. */
export function adminAuth() {
  ensureApp();
  return getAuth();
}

/** Admin Firestore, initialising the default app on first use. */
export function adminDb() {
  ensureApp();
  return getFirestore();
}
