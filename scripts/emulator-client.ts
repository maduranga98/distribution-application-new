/**
 * Helpers for talking to the local Firebase emulators from scripts and tests.
 * Everything here targets emulators only: the emulator host variables are set
 * before firebase-admin is initialised, so no call can reach a live project.
 */
import { readFileSync } from 'node:fs';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

function defaultProjectId(): string {
  try {
    const rc = JSON.parse(readFileSync(new URL('../.firebaserc', import.meta.url), 'utf8')) as {
      projects?: { default?: string };
    };
    return rc.projects?.default ?? 'demo-distribution';
  } catch {
    return 'demo-distribution';
  }
}

export const PROJECT_ID: string =
  process.env.GCLOUD_PROJECT ?? process.env.FIREBASE_PROJECT ?? defaultProjectId();
export const REGION = process.env.FUNCTIONS_REGION ?? 'us-central1';

process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';
process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = PROJECT_ID;

const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const FUNCTIONS_HOST = process.env.FUNCTIONS_EMULATOR_HOST ?? '127.0.0.1:5001';

function ensureApp(): void {
  if (getApps().length === 0) initializeApp({ projectId: PROJECT_ID });
}

export function adminAuth() {
  ensureApp();
  return getAuth();
}

export function adminDb() {
  ensureApp();
  return getFirestore();
}

/** Creates (or updates) a user who can call platform-admin-only functions. */
export async function ensurePlatformAdmin(email: string, password: string): Promise<string> {
  const auth = adminAuth();
  let uid: string;
  try {
    uid = (await auth.getUserByEmail(email)).uid;
    await auth.updateUser(uid, { password, disabled: false });
  } catch {
    uid = (await auth.createUser({ email, password, displayName: 'Platform admin' })).uid;
  }
  await auth.setCustomUserClaims(uid, { platformAdmin: true });
  return uid;
}

/** Signs in through the Auth emulator and returns a fresh ID token carrying the user's claims. */
export async function signIn(email: string, password: string): Promise<string> {
  const response = await fetch(
    `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=emulator`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    },
  );
  const body = (await response.json()) as { idToken?: string; error?: { message?: string } };
  if (!response.ok || !body.idToken) {
    throw new Error(`Sign-in failed for ${email}: ${body.error?.message ?? response.status}`);
  }
  return body.idToken;
}

/** A callable function returned an error. `status` is the Firebase code, e.g. PERMISSION_DENIED. */
export class CallableError extends Error {
  constructor(
    readonly status: string,
    message: string,
  ) {
    super(message);
    this.name = 'CallableError';
  }
}

/** Calls a callable function on the Functions emulator, optionally as a signed-in user. */
export async function callCallable<T>(name: string, data: unknown, idToken?: string): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (idToken) headers.Authorization = `Bearer ${idToken}`;
  const response = await fetch(`http://${FUNCTIONS_HOST}/${PROJECT_ID}/${REGION}/${name}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ data }),
  });
  const body = (await response.json()) as {
    result?: T;
    error?: { status?: string; message?: string };
  };
  if (body.error) {
    throw new CallableError(body.error.status ?? 'UNKNOWN', body.error.message ?? 'Call failed');
  }
  return body.result as T;
}
