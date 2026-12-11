import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { storage } from '../firebase';
import { compressImage, imageExtension } from '../lib/image';

/** Longest side of a stored product image, in pixels. */
export const PRODUCT_IMAGE_MAX_SIZE = 800;

/** Shrinks a picked image for upload. */
export function compressProductImage(file: File): Promise<Blob> {
  return compressImage(file, PRODUCT_IMAGE_MAX_SIZE);
}

/** Uploads a compressed product image under a fresh name (so caches never serve a stale one). */
export async function uploadProductImage(
  companyId: string,
  productId: string,
  blob: Blob,
): Promise<{ url: string; path: string }> {
  const path = `companies/${companyId}/products/${productId}-${Date.now()}.${imageExtension(blob.type)}`;
  const fileRef = ref(storage, path);
  await uploadBytes(fileRef, blob, {
    contentType: blob.type,
    cacheControl: 'public,max-age=31536000,immutable',
  });
  return { url: await getDownloadURL(fileRef), path };
}

/** Removes an image file. Best effort: a leftover file is harmless, so failures are ignored. */
export async function deleteProductImage(path: string): Promise<void> {
  if (!path) return;
  try {
    await deleteObject(ref(storage, path));
  } catch {
    // Already gone or not permitted; nothing depends on it.
  }
}
