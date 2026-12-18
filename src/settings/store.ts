/**
 * Settings: providers, presets and defaults, persisted as one JSON document.
 * Platform-free so it is unit tested in Node; the app plugs in file storage.
 */
import type { PipelineStep } from '../engine/pipeline';
import { ALL_FORMATS, type ProviderLimits, type ProviderProfile, type ProviderResolver } from '../engine/providers';
import { builtinProviders, DEFAULT_PROVIDER_ID } from './builtinProviders';
import { builtinPresets, SHARE_PRESET_ID, type SavedPreset } from './presets';

export const SETTINGS_VERSION = 1;

export interface Settings {
  version: number;
  providers: ProviderProfile[];
  presets: SavedPreset[];
  /** Provider used wherever a preset step says 'default'. */
  defaultProviderId: string;
  /** Preset the share sheet runs without asking. */
  sharePresetId: string;
  /** Use on-device text recognition to avoid cutting through text. */
  useText: boolean;
}

export interface SettingsStorage {
  read(): Promise<string | null>;
  write(data: string): Promise<void>;
}

export function memoryStorage(initial: string | null = null): SettingsStorage & { data: string | null } {
  const s = {
    data: initial,
    async read() {
      return s.data;
    },
    async write(d: string) {
      s.data = d;
    },
  };
  return s;
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

export function defaultSettings(): Settings {
  return {
    version: SETTINGS_VERSION,
    providers: clone(builtinProviders),
    presets: clone(builtinPresets),
    defaultProviderId: DEFAULT_PROVIDER_ID,
    sharePresetId: SHARE_PRESET_ID,
    useText: true,
  };
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown): string | undefined => (typeof x === 'string' && x.trim() ? x : undefined);

function cleanLimits(raw: unknown): ProviderLimits {
  const out: ProviderLimits = {};
  if (!isObj(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (k === 'formats') {
      if (Array.isArray(v)) out.formats = ALL_FORMATS.filter((f) => v.includes(f));
    } else if (k === 'bytesAreBase64') {
      out.bytesAreBase64 = v === true;
    } else if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      (out as Record<string, number>)[k] = v;
    }
  }
  return out;
}

function cleanProvider(raw: unknown): ProviderProfile | null {
  if (!isObj(raw) || !str(raw.id) || !str(raw.name)) return null;
  return {
    id: raw.id as string,
    name: raw.name as string,
    notes: str(raw.notes),
    source: str(raw.source),
    builtin: raw.builtin === true || undefined,
    limits: cleanLimits(raw.limits),
  };
}

function cleanPreset(raw: unknown): SavedPreset | null {
  if (!isObj(raw) || !str(raw.id) || typeof raw.name !== 'string' || !Array.isArray(raw.steps)) return null;
  const steps: PipelineStep[] = [];
  for (const s of raw.steps) {
    if (!isObj(s) || !str(s.tool)) continue;
    steps.push({ tool: s.tool as string, params: isObj(s.params) ? s.params : undefined, enabled: s.enabled === false ? false : undefined });
  }
  return { id: raw.id as string, name: raw.name, description: str(raw.description), builtin: raw.builtin === true || undefined, steps };
}

/**
 * Turn whatever was stored (possibly old, partial or corrupt) into valid
 * settings: drop broken entries, add built-ins that are missing (new app
 * versions may ship more), and repair dangling defaults.
 */
export function normalizeSettings(raw: unknown): Settings {
  const d = defaultSettings();
  if (!isObj(raw)) return d;
  const uniq = <T extends { id: string }>(xs: (T | null)[]) => {
    const seen = new Set<string>();
    return xs.filter((x): x is T => !!x && !seen.has(x.id) && !!seen.add(x.id));
  };
  const providers = uniq(Array.isArray(raw.providers) ? raw.providers.map(cleanProvider) : []);
  const presets = uniq(Array.isArray(raw.presets) ? raw.presets.map(cleanPreset) : []);
  for (const b of d.providers) if (!providers.some((p) => p.id === b.id)) providers.push(b);
  for (const b of d.presets) if (!presets.some((p) => p.id === b.id)) presets.push(b);
  // Built-in ids always keep their built-in flag.
  for (const p of providers) p.builtin = builtinProviders.some((b) => b.id === p.id) || undefined;
  for (const p of presets) p.builtin = builtinPresets.some((b) => b.id === p.id) || undefined;
  const defaultProviderId = providers.some((p) => p.id === raw.defaultProviderId) ? (raw.defaultProviderId as string) : d.defaultProviderId;
  const sharePresetId = presets.some((p) => p.id === raw.sharePresetId) ? (raw.sharePresetId as string) : d.sharePresetId;
  return { version: SETTINGS_VERSION, providers, presets, defaultProviderId, sharePresetId, useText: raw.useText !== false };
}

type Listener = (s: Settings) => void;

export class SettingsStore {
  private state: Settings = defaultSettings();
  private listeners = new Set<Listener>();
  private writing: Promise<void> = Promise.resolve();
  loaded = false;
  /** Set when the last save failed (e.g. storage full); cleared by the next successful save. */
  saveError: Error | null = null;

  constructor(private storage: SettingsStorage) {}

  async load(): Promise<Settings> {
    let raw: unknown = null;
    try {
      const text = await this.storage.read();
      raw = text ? JSON.parse(text) : null;
    } catch {
      raw = null; // Corrupt file: start from defaults rather than crash.
    }
    this.state = normalizeSettings(raw);
    this.loaded = true;
    this.emit();
    return this.state;
  }

  get = (): Settings => this.state;

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  /** Wait for pending writes (tests, and before the share extension exits). Rejects if the last save failed. */
  async flush(): Promise<void> {
    await this.writing;
    if (this.saveError) throw this.saveError;
  }

  private emit() {
    for (const l of this.listeners) l(this.state);
  }

  private commit(next: Settings) {
    this.state = normalizeSettings(next);
    this.emit();
    const data = JSON.stringify(this.state);
    // Each write runs after the previous one, even if that one failed.
    this.writing = this.writing.then(async () => {
      const hadError = !!this.saveError;
      try {
        await this.storage.write(data);
        this.saveError = null;
      } catch (e) {
        this.saveError = e instanceof Error ? e : new Error(String(e));
      }
      if (hadError !== !!this.saveError) {
        this.state = { ...this.state }; // New snapshot so React subscribers re-render.
        this.emit();
      }
    });
  }

  // Providers

  /** Resolves ids for the pipeline; 'default' is the default provider. */
  resolveProvider: ProviderResolver = (id) => {
    const s = this.state;
    const want = id === 'default' ? s.defaultProviderId : id;
    return s.providers.find((p) => p.id === want);
  };

  saveProvider(p: ProviderProfile) {
    const s = clone(this.state);
    const i = s.providers.findIndex((x) => x.id === p.id);
    if (i >= 0) s.providers[i] = clone(p);
    else s.providers.push(clone(p));
    this.commit(s);
  }

  /** Deletes a custom provider. Presets that named it fall back to the default provider. */
  removeProvider(id: string) {
    if (builtinProviders.some((b) => b.id === id)) throw new Error('Built-in providers can be edited or restored, not deleted.');
    const s = clone(this.state);
    s.providers = s.providers.filter((p) => p.id !== id);
    for (const preset of s.presets) for (const step of preset.steps) if (step.params?.provider === id) step.params.provider = 'default';
    if (s.defaultProviderId === id) s.defaultProviderId = DEFAULT_PROVIDER_ID;
    this.commit(s);
  }

  restoreProvider(id: string) {
    const b = builtinProviders.find((x) => x.id === id);
    if (b) this.saveProvider(b);
  }

  setDefaultProvider(id: string) {
    this.commit({ ...clone(this.state), defaultProviderId: id });
  }

  // Presets

  savePreset(p: SavedPreset) {
    const s = clone(this.state);
    const i = s.presets.findIndex((x) => x.id === p.id);
    if (i >= 0) s.presets[i] = clone(p);
    else s.presets.push(clone(p));
    this.commit(s);
  }

  removePreset(id: string) {
    if (builtinPresets.some((b) => b.id === id)) throw new Error('Built-in presets can be edited or restored, not deleted.');
    const s = clone(this.state);
    s.presets = s.presets.filter((p) => p.id !== id);
    this.commit(s);
  }

  restorePreset(id: string) {
    const b = builtinPresets.find((x) => x.id === id);
    if (b) this.savePreset(b);
  }

  setSharePreset(id: string) {
    this.commit({ ...clone(this.state), sharePresetId: id });
  }

  setUseText(useText: boolean) {
    this.commit({ ...clone(this.state), useText });
  }

  /** The preset the share flow should run. */
  sharePreset(): SavedPreset {
    const s = this.state;
    return s.presets.find((p) => p.id === s.sharePresetId) ?? s.presets[0];
  }

  /** Options for runPipeline that carry these settings. */
  runOptions(): { useText: boolean; providers: ProviderResolver } {
    return { useText: this.state.useText, providers: this.resolveProvider };
  }
}
