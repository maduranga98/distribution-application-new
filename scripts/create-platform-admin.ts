/**
 * One-time setup: makes the first platform administrator.
 *
 * The app never allows self-signup and no screen can create the first platform
 * admin, so this script sets the `platformAdmin` custom claim on an account
 * with the Admin SDK. After that, the admin signs in at /login and creates
 * further platform admins from the console (Platform users).
 *
 *   npm run platform-admin -- owner@example.com
 *   npm run platform-admin -- owner@example.com --name "Jane Perera"
 *   npm run platform-admin -- owner@example.com --password "ChooseAStrongOne1"
 *   npm run platform-admin -- owner@example.com --project my-project --yes
 *
 * - If the email has no account yet, one is created (with --password, or a
 *   random password that is printed once).
 * - If it has an account, the claim is added to it. An account that belongs to
 *   a company cannot become a platform admin: a platform admin has no companyId.
 * - Credentials: run `gcloud auth application-default login`, or set
 *   GOOGLE_APPLICATION_CREDENTIALS to a service-account key file for the project.
 * - With FIREBASE_AUTH_EMULATOR_HOST and FIRESTORE_EMULATOR_HOST set, it talks
 *   to the emulators instead and asks for no confirmation.
 *
 * The admin must sign out and in again to pick up the new claim.
 */
import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, type Firestore } from 'firebase-admin/firestore';

export type Options = {
  email: string;
  name: string | null;
  password: string | null;
  project: string | null;
  yes: boolean;
};

export type Outcome = {
  uid: string;
  email: string;
  /** True when the account was created by this run. */
  created: boolean;
  /** Set only when this run generated or was given a password for a new account. */
  password: string | null;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 10;

/** Reads `<email> [--name n] [--password p] [--project id] [--yes]`. Throws a message fit to print. */
export function parseArgs(argv: readonly string[]): Options {
  const options: Options = { email: '', name: null, password: null, project: null, yes: false };
  const valueOf = (index: number, flag: string): string => {
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`${flag} needs a value`);
    return value;
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] as string;
    if (arg === '--yes') options.yes = true;
    else if (arg === '--name') options.name = valueOf(index++, arg).trim();
    else if (arg === '--password') options.password = valueOf(index++, arg);
    else if (arg === '--project') options.project = valueOf(index++, arg).trim();
    else if (arg.startsWith('--')) throw new Error(`Unknown option ${arg}`);
    else if (options.email === '') options.email = arg.trim().toLowerCase();
    else throw new Error(`Unexpected argument ${arg}`);
  }
  if (!EMAIL.test(options.email))
    throw new Error("Give the admin's email: npm run platform-admin -- owner@example.com");
  if (options.password !== null && options.password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`--password must have at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  return options;
}

/** A random password without look-alike characters. */
export function generatePassword(length = 16): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const all = upper + lower + digits;
  const pick = (source: string) => source.charAt(randomInt(source.length));
  const chars = [pick(upper), pick(lower), pick(digits)];
  while (chars.length < length) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j] as string, chars[i] as string];
  }
  return chars.join('');
}

/**
 * Grants the platformAdmin claim and records the admin in platformUsers (the
 * console's list). Safe to run again: it never removes other claims, and it
 * leaves an existing password alone unless one is given.
 */
export async function grantPlatformAdmin(
  auth: Auth,
  db: Firestore,
  options: Pick<Options, 'email' | 'name' | 'password'>,
): Promise<Outcome> {
  let created = false;
  let password: string | null = null;
  let user;
  try {
    user = await auth.getUserByEmail(options.email);
  } catch (error) {
    if ((error as { code?: string }).code !== 'auth/user-not-found') throw error;
    password = options.password ?? generatePassword();
    user = await auth.createUser({
      email: options.email,
      password,
      displayName: options.name ?? options.email.split('@')[0],
      emailVerified: false,
      disabled: false,
    });
    created = true;
  }

  const claims = user.customClaims ?? {};
  if (typeof claims.companyId === 'string' && claims.companyId !== '') {
    throw new Error(
      `${options.email} belongs to a company (${claims.companyId}). A platform admin has no company: use a different email.`,
    );
  }

  const updates: { password?: string; disabled: boolean; displayName?: string } = {
    disabled: false,
  };
  if (!created && options.password) updates.password = options.password;
  if (!created && options.name) updates.displayName = options.name;
  await auth.updateUser(user.uid, updates);
  await auth.setCustomUserClaims(user.uid, { ...claims, platformAdmin: true });
  await auth.revokeRefreshTokens(user.uid);

  const ref = db.doc(`platformUsers/${user.uid}`);
  const existing = await ref.get();
  await ref.set(
    {
      uid: user.uid,
      email: options.email,
      displayName: options.name ?? user.displayName ?? options.email.split('@')[0],
      active: true,
      updatedAt: FieldValue.serverTimestamp(),
      ...(existing.exists ? {} : { createdBy: 'script', createdAt: FieldValue.serverTimestamp() }),
    },
    { merge: true },
  );

  return { uid: user.uid, email: options.email, created, password: created ? password : null };
}

function defaultProject(): string | null {
  try {
    const rc = JSON.parse(readFileSync(new URL('../.firebaserc', import.meta.url), 'utf8')) as {
      projects?: { default?: string };
    };
    return rc.projects?.default ?? null;
  } catch {
    return null;
  }
}

async function confirm(project: string, email: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(
      `This gives ${email} full platform access on the LIVE project "${project}".\nType the project id to continue: `,
    );
    return answer.trim() === project;
  } finally {
    rl.close();
  }
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const emulator = Boolean(process.env.FIREBASE_AUTH_EMULATOR_HOST);
  const project =
    options.project ??
    process.env.GCLOUD_PROJECT ??
    process.env.GOOGLE_CLOUD_PROJECT ??
    defaultProject();
  if (!project) throw new Error('No project: pass --project <id> or set GCLOUD_PROJECT.');

  if (emulator && !process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIREBASE_AUTH_EMULATOR_HOST is set but FIRESTORE_EMULATOR_HOST is not.');
  }
  console.log(emulator ? `Using the emulators (project "${project}")` : `Project: ${project}`);
  if (!emulator && !options.yes && !(await confirm(project, options.email))) {
    throw new Error('Cancelled: the project id did not match.');
  }

  if (getApps().length === 0) initializeApp({ projectId: project });
  const outcome = await grantPlatformAdmin(getAuth(), getFirestore(), options);

  console.log(`\nPlatform admin ready: ${outcome.email} (uid ${outcome.uid})`);
  if (outcome.created) {
    console.log('Account created.');
    if (outcome.password) {
      console.log(`Temporary password (shown once): ${outcome.password}`);
      console.log('Change it after the first sign-in with "Forgot password" on the login page.');
    }
  } else {
    console.log('Existing account updated: the platformAdmin claim is set.');
  }
  console.log('Sign out and in again to pick up the claim, then open /platform.');
}

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
