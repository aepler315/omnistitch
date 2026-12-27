import { Platform } from 'react-native';
import { getPendingResultAsync, launchImageLibraryAsync } from 'expo-image-picker';

/** Lets the user pick images, in the order they tap them. Empty when cancelled. */
export async function pickImages(): Promise<string[]> {
  const r = await launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, orderedSelection: true, quality: 1 });
  return r.canceled ? [] : r.assets.map((a) => a.uri);
}

/** Android can close the app while the picker is open; this returns what was picked then. */
export async function recoverPickedImages(): Promise<string[]> {
  if (Platform.OS !== 'android') return [];
  const r = await getPendingResultAsync();
  return r && 'assets' in r && r.assets ? r.assets.map((a) => a.uri) : [];
}
