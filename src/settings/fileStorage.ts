/**
 * Settings file in the app's documents folder. The iOS share extension only
 * hands images over and opens the app, so it never needs to read this file.
 */
import { File, Paths } from 'expo-file-system';
import type { SettingsStorage } from './store';

export function fileStorage(name = 'settings.json'): SettingsStorage {
  const file = () => new File(Paths.document, name);
  return {
    async read() {
      const f = file();
      return f.exists ? f.text() : null;
    },
    async write(data) {
      // Write a temp file, then move it over the old one, so a crash mid-write can't corrupt settings.
      const tmp = new File(Paths.document, `${name}.tmp`);
      tmp.create({ overwrite: true });
      await tmp.write(data);
      await tmp.move(file(), { overwrite: true });
    },
  };
}
