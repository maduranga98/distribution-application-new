import { randomUUID } from 'node:crypto';
import { getStorage } from 'firebase-admin/storage';
import { adminDb } from '../admin';

/** A file handle in the default bucket. */
type StorageFile = ReturnType<ReturnType<typeof defaultBucket>['file']>;

/** The default bucket, falling back to the project's standard name when no bucket is configured. */
export function defaultBucket() {
  adminDb(); // makes sure the default app exists
  try {
    return getStorage().bucket();
  } catch {
    const project = process.env.GCLOUD_PROJECT ?? '';
    return getStorage().bucket(`${project}.appspot.com`);
  }
}

function emulatorBase(): string | null {
  const host = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
  if (!host) return null;
  return host.startsWith('http') ? host : `http://${host}`;
}

/**
 * A time-limited read URL for a private file. In production this is a V4
 * signed URL (the functions service account needs the Service Account Token
 * Creator role on itself). The Storage emulator cannot sign, so it gets the
 * emulator's direct media URL.
 */
export async function signedReadUrl(file: StorageFile, expiresAtMs: number): Promise<string> {
  const base = emulatorBase();
  if (base) {
    return `${base}/v0/b/${file.bucket.name}/o/${encodeURIComponent(file.name)}?alt=media`;
  }
  const [url] = await file.getSignedUrl({ version: 'v4', action: 'read', expires: expiresAtMs });
  return url;
}

/**
 * Saves a public-by-token file (the company logo) and returns its download URL,
 * the same kind of URL the dashboard's own logo upload produces.
 */
export async function saveWithDownloadToken(
  path: string,
  data: Buffer,
  contentType: string,
): Promise<string> {
  const bucket = defaultBucket();
  const token = randomUUID();
  await bucket.file(path).save(data, {
    contentType,
    resumable: false,
    metadata: {
      cacheControl: 'public,max-age=31536000,immutable',
      metadata: { firebaseStorageDownloadTokens: token },
    },
  });
  const base = emulatorBase() ?? 'https://firebasestorage.googleapis.com';
  return `${base}/v0/b/${bucket.name}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}
