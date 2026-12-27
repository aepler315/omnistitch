/** Web version: results are blob URLs, saved as downloads. */
import type { EncodedImage } from '../engine/core/types';
import { fileExtension, mimeType } from '../run/format';
import type { OutputImage } from '../run/processImages';

const blobs = new Map<string, Blob>();

export function clearOldOutputs(): void {
  for (const uri of blobs.keys()) URL.revokeObjectURL(uri);
  blobs.clear();
}

export function outputSaver(): (image: EncodedImage, index: number, count: number) => Promise<string> {
  return async (image) => {
    const blob = new Blob([image.bytes as Uint8Array<ArrayBuffer>], { type: mimeType(image) });
    const uri = URL.createObjectURL(blob);
    blobs.set(uri, blob);
    return uri;
  };
}

const blobOf = (image: OutputImage): Blob => {
  const blob = blobs.get(image.uri);
  if (!blob) throw new Error('This image is no longer available. Run the preset again.');
  return blob;
};

export async function shareImage(image: OutputImage): Promise<void> {
  const file = new File([blobOf(image)], `omnistitch.${fileExtension(image)}`, { type: mimeType(image) });
  if (!navigator.canShare?.({ files: [file] })) throw new Error('This browser can’t share images. Download or copy it instead.');
  try {
    await navigator.share({ files: [file] });
  } catch (e) {
    if ((e as Error).name !== 'AbortError') throw e; // Closing the share sheet is not an error.
  }
}

/** Browsers only accept PNG on the clipboard. */
async function toPng(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/png') return blob;
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not convert the image to PNG.'))), 'image/png'));
}

export async function copyImage(image: OutputImage): Promise<void> {
  if (!navigator.clipboard?.write) throw new Error('This browser can’t copy images.');
  // Passing the promise keeps Safari's "must be called from a tap" rule satisfied.
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': toPng(blobOf(image)) })]);
}

export const savedMessage = 'Downloaded';
export const saveLabel = 'Download';

export async function saveImages(images: OutputImage[]): Promise<boolean> {
  for (const [i, image] of images.entries()) {
    const a = document.createElement('a');
    a.href = image.uri;
    a.download = `omnistitch${images.length > 1 ? `-${i + 1}` : ''}.${fileExtension(image)}`;
    a.click();
  }
  return true;
}
