/**
 * Web build (GitHub Pages): no documents folder, so settings live in localStorage.
 * Metro picks this file over fileStorage.ts when bundling for web.
 */
import type { SettingsStorage } from './store';

export function fileStorage(name = 'settings.json'): SettingsStorage {
  const key = `omnistitch:${name}`;
  return {
    async read() {
      return globalThis.localStorage?.getItem(key) ?? null;
    },
    async write(data) {
      globalThis.localStorage?.setItem(key, data);
    },
  };
}
