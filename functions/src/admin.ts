import { getApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

/**
 * Makes sure the DEFAULT app exists. Checking the default app by name (not
 * "any app") matters: a runtime that registers only a named app, as the
 * Functions emulator does for Firestore triggers, would otherwise leave the
 * default app uninitialised and every Admin SDK call would throw.
 */
function ensureApp(): void {
  try {
    getApp();
  } catch {
    initializeApp();
  }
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
