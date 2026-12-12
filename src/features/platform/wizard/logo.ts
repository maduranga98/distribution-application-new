import { compressImage, isAcceptedImageType, MAX_IMAGE_INPUT_BYTES } from '../../../lib/image';
import type { LogoPayload } from '../../../lib/platform';

export type PreparedLogo = { payload: LogoPayload; previewUrl: string };

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunk = 0x8000;
  let binary = '';
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function contentTypeOf(blob: Blob): LogoPayload['contentType'] {
  if (blob.type === 'image/jpeg') return 'image/jpeg';
  if (blob.type === 'image/png') return 'image/png';
  return 'image/webp';
}

/**
 * Resizes a chosen image and encodes it for the createCompany payload. The
 * logo cannot be uploaded to Storage from the browser (the company does not
 * exist yet), so the function stores it. Throws for an unsupported or oversized file.
 */
export async function prepareLogo(file: File): Promise<PreparedLogo> {
  if (!isAcceptedImageType(file.type) || file.size > MAX_IMAGE_INPUT_BYTES) {
    throw new Error('Unsupported image');
  }
  const blob = await compressImage(file);
  return {
    payload: { contentType: contentTypeOf(blob), data: await toBase64(blob) },
    previewUrl: URL.createObjectURL(blob),
  };
}
