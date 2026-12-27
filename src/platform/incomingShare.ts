/** Images and screen recordings shared to OmniStitch from other apps (iOS share extension, Android SEND intents). */
import { Platform } from 'react-native';
import { File, Directory, Paths } from 'expo-file-system';
import type { Delivery } from '../run/inbox';
import { clearSharedPayloads, getResolvedSharedPayloadsAsync, getSharedPayloads } from 'expo-sharing';

/**
 * Copies shared files into our own cache and clears the share, so the same
 * share is never delivered twice. Copies are needed because clearing deletes
 * expo-sharing's files.
 */
export async function takeShared(): Promise<Delivery> {
  const is = (type: 'image' | 'video') => (p: { shareType?: string; mimeType?: string }) => p.shareType === type || !!p.mimeType?.startsWith(`${type}/`);
  const payloads = getSharedPayloads();
  const kind = payloads.some(is('image')) ? 'images' : 'recording';
  const wanted = is(kind === 'images' ? 'image' : 'video');
  const raw = payloads.filter(wanted);
  let uris: string[] = raw.flatMap((p) => (p.value ? [p.value] : []));
  // Android hands over content:// uris; resolving copies them to files. iOS already gives files,
  // and resolving there would fetch any web link shared next to the file, so it is skipped.
  if (Platform.OS === 'android' && raw.length) {
    uris = (await getResolvedSharedPayloadsAsync()).filter(wanted).flatMap((p) => (p.contentUri ? [p.contentUri] : []));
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
  return { kind, uris: kind === 'recording' ? out.slice(0, 1) : out };
}
