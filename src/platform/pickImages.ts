import { Platform } from 'react-native';
import { getPendingResultAsync, launchImageLibraryAsync, requestMediaLibraryPermissionsAsync, type ImagePickerAsset } from 'expo-image-picker';
import type { Delivery } from '../run/inbox';

const deliveryOf = (assets: ImagePickerAsset[]): Delivery => ({ kind: assets[0]?.type === 'video' ? 'recording' : 'images', uris: assets.map((a) => a.uri) });

/** Lets the user pick images, in the order they tap them. Empty when cancelled. */
export async function pickImages(): Promise<Delivery> {
  const r = await launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, orderedSelection: true, quality: 1 });
  return { kind: 'images', uris: r.canceled ? [] : r.assets.map((a) => a.uri) };
}

/** Lets the user pick one screen recording. Empty when cancelled. */
export async function pickRecording(): Promise<Delivery> {
  // iOS needs photo access to hand over the original video, and would otherwise ask after the video was picked.
  if (Platform.OS === 'ios') await requestMediaLibraryPermissionsAsync();
  const r = await launchImageLibraryAsync({ mediaTypes: ['videos'] });
  return { kind: 'recording', uris: r.canceled ? [] : r.assets.slice(0, 1).map((a) => a.uri) };
}

/** Android can close the app while the picker is open; this returns what was picked then. */
export async function recoverPicked(): Promise<Delivery> {
  if (Platform.OS !== 'android') return deliveryOf([]);
  const r = await getPendingResultAsync();
  return deliveryOf(r && 'assets' in r && r.assets ? r.assets : []);
}
