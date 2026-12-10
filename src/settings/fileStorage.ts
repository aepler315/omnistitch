/**
 * Settings file in the app's documents folder. Step 3 (share sheet) may move
 * it to a shared app-group container so the iOS share extension can read it.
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
      tmp.write(data);
      await tmp.move(file(), { overwrite: true });
    },
  };
}
