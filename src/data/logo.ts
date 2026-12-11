import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { storage } from '../firebase';
import { imageExtension } from '../lib/image';

/** Uploads a compressed logo under a fresh name (so caches never serve a stale one). */
export async function uploadLogo(
  companyId: string,
  blob: Blob,
): Promise<{ url: string; path: string }> {
  const path = `companies/${companyId}/branding/logo-${Date.now()}.${imageExtension(blob.type)}`;
  const fileRef = ref(storage, path);
  await uploadBytes(fileRef, blob, {
    contentType: blob.type,
    cacheControl: 'public,max-age=31536000,immutable',
  });
  return { url: await getDownloadURL(fileRef), path };
}

/** Removes a logo file. Best effort: a leftover file is harmless, so failures are ignored. */
export async function deleteLogo(path: string): Promise<void> {
  if (!path) return;
  try {
    await deleteObject(ref(storage, path));
  } catch {
    // Already gone or not permitted; nothing depends on it.
  }
}
