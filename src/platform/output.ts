/** Where finished images go: cache files, the share sheet, the clipboard, the photo library. */
import { Platform } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Directory, File, Paths } from 'expo-file-system';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import { shareAsync } from 'expo-sharing';
import type { EncodedImage } from '../engine/core/types';
import { fileExtension, mimeType } from '../run/format';
import type { OutputImage } from '../run/processImages';

const outputDir = () => new Directory(Paths.cache, 'omnistitch-out');

const KEEP_MS = 60 * 60 * 1000;

/** Deletes results of earlier runs, except recent ones: the app they were shared to may still be reading them. */
export function clearOldOutputs(now = Date.now()): void {
  const dir = outputDir();
  if (!dir.exists) return;
  for (const f of dir.list()) {
    const stamp = Number(/^omnistitch-(\d+)/.exec(f.name)?.[1] ?? 0);
    if (now - stamp > KEEP_MS) f.delete();
  }
}

/** A saver for one run; names are unique so image caches never show an old result. */
export function outputSaver(): (image: EncodedImage, index: number, count: number) => Promise<string> {
  const stamp = Date.now();
  return async (image, index, count) => {
    const dir = outputDir();
    dir.create({ intermediates: true, idempotent: true });
    const file = new File(dir, `omnistitch-${stamp}${count > 1 ? `-${index + 1}` : ''}.${fileExtension(image)}`);
    await file.write(image.bytes);
    return file.uri;
  };
}

export async function shareImage(image: OutputImage): Promise<void> {
  await shareAsync(image.uri, { mimeType: mimeType(image), dialogTitle: 'Share image' });
}

export async function copyImage(image: OutputImage): Promise<void> {
  await Clipboard.setImageAsync(await new File(image.uri).base64());
}

export const savedMessage = 'Saved to Photos';
export const saveLabel = 'Save to Photos';

/** Resolves to false when the user declines photo access. */
export async function saveImages(images: OutputImage[]): Promise<boolean> {
  // Adding images needs no permission from Android 11 (API 30); iOS asks for add-only access.
  if (Platform.OS !== 'android' || Number(Platform.Version) < 30) {
    if (!(await requestPermissionsAsync(true)).granted) return false;
  }
  for (const image of images) await Asset.create(image.uri);
  return true;
}
