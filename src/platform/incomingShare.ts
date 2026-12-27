/** Images shared to OmniStitch from other apps (iOS share extension, Android SEND intents). */
import { Platform } from 'react-native';
import { File, Directory, Paths } from 'expo-file-system';
import { clearSharedPayloads, getResolvedSharedPayloadsAsync, getSharedPayloads } from 'expo-sharing';

/**
 * Copies shared images into our own cache and clears the share, so the same
 * share is never delivered twice. Copies are needed because clearing deletes
 * expo-sharing's files.
 */
export async function takeSharedImages(): Promise<string[]> {
  const isImage = (p: { shareType?: string; mimeType?: string }) => p.shareType === 'image' || !!p.mimeType?.startsWith('image/');
  const raw = getSharedPayloads().filter(isImage);
  let uris: string[] = raw.flatMap((p) => (p.value ? [p.value] : []));
  // Android hands over content:// uris; resolving copies them to files. iOS already gives files,
  // and resolving there would fetch any web link shared next to the image, so it is skipped.
  if (Platform.OS === 'android' && raw.length) {
    uris = (await getResolvedSharedPayloadsAsync()).filter(isImage).flatMap((p) => (p.contentUri ? [p.contentUri] : []));
  }
  const dir = new Directory(Paths.cache, 'omnistitch-in');
  if (dir.exists) dir.delete();
  dir.create({ intermediates: true });
  const out: string[] = [];
  for (const [i, uri] of uris.entries()) {
    const src = new File(uri.replace(/^file:\/(?!\/)/, 'file:///'));
    const dst = new File(dir, `${Date.now()}-${i}${src.extension}`);
    await src.copy(dst);
    out.push(dst.uri);
  }
  clearSharedPayloads();
  return out;
}
