import { takeSharedImages } from '../platform/incomingShare';
import { inbox } from '../run/inbox';

/** Shares arrive as omnistitch://expo-sharing, both on a cold start and while the app is open. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    if (new URL(path).hostname === 'expo-sharing') {
      void inbox.receive(takeSharedImages);
      return '/process';
    }
  } catch {
    // Not a full URL: an ordinary in-app path.
  }
  return path;
}
