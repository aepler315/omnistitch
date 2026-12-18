/** Step 2: providers, presets, settings storage and the fitProvider tool. */
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createDefaultRegistry, createImage, fillRect, fitProvider, MB, MemoryBackend, providerTargets, resolveParams, runPipeline, type ProviderProfile, type RgbaImage, type ToolContext } from '../src/engine';
import {
  builtinPresets,
  builtinProviders,
  defaultSettings,
  memoryStorage,
  normalizeSettings,
  SettingsStore,
  SHARE_PRESET_ID,
  validatePreset,
} from '../src/settings';
import { SCREENS, sharpCodec } from './helpers';

const registry = createDefaultRegistry();
const byId = (id: string) => builtinProviders.find((p) => p.id === id)!;

/** Noisy photo-like image: compresses badly, so byte limits bite. */
function noise(w: number, h: number, seed = 1): RgbaImage {
  const img = createImage(w, h, [0, 0, 0, 255]);
  let s = seed;
  for (let i = 0; i < img.data.length; i += 4) {
    s = (s * 16807) % 2147483647;
    img.data[i] = s & 255;
    img.data[i + 1] = (s >> 8) & 255;
    img.data[i + 2] = (s >> 16) & 255;
  }
  return img;
}

function ctxWith(backend: MemoryBackend, providers: ProviderProfile[]): ToolContext {
  return { backend, useText: false, analysisWidth: 720, providers: (id) => providers.find((p) => p.id === (id === 'default' ? providers[0].id : id)) };
}

describe('settings normalization', () => {
  it('falls back to defaults for missing or garbage data', () => {
    expect(normalizeSettings(null)).toEqual(defaultSettings());
    expect(normalizeSettings('nope')).toEqual(defaultSettings());
    expect(normalizeSettings({ providers: 'x', presets: 3 })).toEqual(defaultSettings());
  });

  it('keeps user data, drops broken entries, re-adds built-ins and repairs defaults', () => {
    const s = normalizeSettings({
      providers: [
        { id: 'mine', name: 'Mine', limits: { maxBytes: 1000, maxWidth: -5, formats: ['png', 'gif'], junk: 'x' } },
        { id: 'mine', name: 'Duplicate', limits: {} },
        { name: 'no id' },
      ],
      presets: [{ id: 'p1', name: 'P', steps: [{ tool: 'trim' }, { nope: true }] }],
      defaultProviderId: 'gone',
      sharePresetId: 'p1',
    });
    const mine = s.providers.find((p) => p.id === 'mine')!;
    expect(mine.limits).toEqual({ maxBytes: 1000, formats: ['png'] });
    expect(s.providers.filter((p) => p.id === 'mine')).toHaveLength(1);
    expect(s.providers.length).toBe(builtinProviders.length + 1);
    expect(s.presets.find((p) => p.id === 'p1')!.steps).toEqual([{ tool: 'trim', params: undefined, enabled: undefined }]);
    expect(s.presets.length).toBe(builtinPresets.length + 1);
    expect(s.defaultProviderId).toBe(defaultSettings().defaultProviderId);
    expect(s.sharePresetId).toBe('p1');
  });

  it('does not let stored data claim to be built-in', () => {
    const s = normalizeSettings({ providers: [{ id: 'fake', name: 'Fake', builtin: true, limits: {} }] });
    expect(s.providers.find((p) => p.id === 'fake')!.builtin).toBeUndefined();
  });
});

describe('SettingsStore', () => {
  it('persists changes and loads them back', async () => {
    const storage = memoryStorage();
    const a = new SettingsStore(storage);
    await a.load();
    a.saveProvider({ id: 'local', name: 'Local model', limits: { maxLongSide: 1024 } });
    a.setDefaultProvider('local');
    a.setSharePreset('stitch-for-llm');
    await a.flush();
    const b = new SettingsStore(storage);
    await b.load();
    expect(b.resolveProvider('default')!.name).toBe('Local model');
    expect(b.sharePreset().id).toBe('stitch-for-llm');
  });

  it('reports a failed save, keeps saving later changes, and clears the error once one works', async () => {
    const storage = memoryStorage();
    let fail = true;
    const write = storage.write;
    storage.write = async (d) => {
      if (fail) throw new Error('disk full');
      return write(d);
    };
    const store = new SettingsStore(storage);
    await store.load();
    store.setUseText(false);
    await expect(store.flush()).rejects.toThrow('disk full');
    expect(store.saveError?.message).toBe('disk full');
    fail = false;
    store.setUseText(true);
    await store.flush();
    expect(store.saveError).toBeNull();
    expect(JSON.parse(storage.data!).useText).toBe(true);
  });

  it('survives a corrupt settings file', async () => {
    const store = new SettingsStore(memoryStorage('{not json'));
    expect(await store.load()).toEqual(defaultSettings());
  });

  it('notifies subscribers', async () => {
    const store = new SettingsStore(memoryStorage());
    await store.load();
    const fn = vi.fn();
    store.subscribe(fn);
    store.setUseText(false);
    expect(fn).toHaveBeenCalledWith(expect.objectContaining({ useText: false }));
  });

  it('deleting a provider points its presets and the default back at the default provider', async () => {
    const store = new SettingsStore(memoryStorage());
    await store.load();
    store.saveProvider({ id: 'tmp', name: 'Temp', limits: {} });
    store.setDefaultProvider('tmp');
    store.savePreset({ id: 'uses-tmp', name: 'Uses tmp', steps: [{ tool: 'fitProvider', params: { provider: 'tmp' } }] });
    store.removeProvider('tmp');
    const s = store.get();
    expect(s.defaultProviderId).toBe(defaultSettings().defaultProviderId);
    expect(s.presets.find((p) => p.id === 'uses-tmp')!.steps[0].params!.provider).toBe('default');
  });

  it('built-ins can be edited and restored but not deleted', async () => {
    const store = new SettingsStore(memoryStorage());
    await store.load();
    store.saveProvider({ ...byId('claude-api'), limits: { maxBytes: 1 } });
    expect(store.resolveProvider('claude-api')!.limits.maxBytes).toBe(1);
    store.restoreProvider('claude-api');
    expect(store.resolveProvider('claude-api')).toEqual(byId('claude-api'));
    expect(() => store.removeProvider('claude-api')).toThrow();
    expect(() => store.removePreset(SHARE_PRESET_ID)).toThrow();
  });
});

describe('presets', () => {
  const resolve = (id: string) => builtinProviders.find((p) => p.id === (id === 'default' ? 'claude-app' : id));

  it('built-in presets are valid', () => {
    for (const p of builtinPresets) expect(validatePreset(p, registry, resolve).filter((i) => i.level === 'error')).toEqual([]);
  });

  it('flags unknown tools, bad params, missing providers and output steps that are not last', () => {
    const issues = validatePreset(
      {
        id: 'x',
        name: 'X',
        steps: [
          { tool: 'nope' },
          { tool: 'resize', params: { bogus: 1 } },
          { tool: 'fitProvider', params: { provider: 'gone' } },
          { tool: 'compress' },
          { tool: 'trim', enabled: false },
        ],
      },
      registry,
      resolve,
    );
    expect(issues.map((i) => [i.level, i.step])).toEqual([
      ['error', 0],
      ['error', 1],
      ['error', 2],
      ['warning', 2],
    ]);
  });

  it('rejects colours the engine cannot parse, but allows auto where it is the default', () => {
    const run = (tool: string, background: string) => validatePreset({ id: 'x', name: 'X', steps: [{ tool, params: { background } }] }, registry, resolve);
    expect(run('stitch', 'red')).toEqual([expect.objectContaining({ level: 'error', step: 0 })]);
    expect(run('stitch', 'auto')).toHaveLength(1);
    expect(run('stitch', '#fff')).toEqual([]);
    expect(run('squarify', 'auto')).toEqual([]);
    expect(run('squarify', '#12345')).toHaveLength(1);
  });

  it('warns when a provider does not accept the chosen format', () => {
    const only = (id: string) => (id === 'jpg' ? { id: 'jpg', name: 'JPEG only', limits: { formats: ['jpeg' as const] } } : undefined);
    const issues = validatePreset({ id: 'x', name: 'X', steps: [{ tool: 'fitProvider', params: { provider: 'jpg', format: 'png' } }] }, registry, only);
    expect(issues).toEqual([expect.objectContaining({ level: 'warning', step: 0 })]);
  });
});

describe('provider targets', () => {
  it('uses what the model sees by default, and hard caps otherwise', () => {
    const claude = byId('claude-api');
    expect(providerTargets(claude, 1, 'recommended').limits).toMatchObject({ maxLongSide: 2576, maxMegapixels: 3.75, maxWidth: 8000 });
    expect(providerTargets(claude, 1, 'max').limits.maxLongSide).toBeUndefined();
    expect(providerTargets(claude, 21, 'max').limits.maxLongSide).toBe(3000);
  });

  it('converts base64 limits and splits total budgets between images', () => {
    expect(providerTargets(byId('claude-api'), 1, 'max').maxFileBytes).toBe(Math.floor((10 * MB * 3) / 4) - 4);
    expect(providerTargets(byId('claude-app'), 1, 'max').maxFileBytes).toBe(10 * MB);
    const gemini = providerTargets(byId('gemini-api'), 4, 'max').maxFileBytes;
    expect(gemini * 4 * (4 / 3)).toBeLessThan(20 * MB);
  });
});

describe('fitProvider', () => {
  it('fits a big image to the resolution the model sees, as PNG', async () => {
    const backend = new MemoryBackend(sharpCodec);
    const img = createImage(3000, 4000, [255, 255, 255, 255]);
    fillRect(img, { x: 100, y: 100, width: 2800, height: 40 }, [0, 0, 0, 255]);
    const r = await fitProvider.run([backend.fromImage(img)], resolveParams(fitProvider), ctxWith(backend, [byId('claude-app')]));
    const f = r.frames[0];
    expect(Math.max(f.width, f.height)).toBeLessThanOrEqual(2576);
    expect(f.width * f.height).toBeLessThanOrEqual(3.75e6);
    expect(f.meta.encoded!.format).toBe('png');
  });

  it('switches to JPEG and stays under a small file limit', async () => {
    const backend = new MemoryBackend(sharpCodec);
    const tiny: ProviderProfile = { id: 'tiny', name: 'Tiny', limits: { maxBytes: 60_000, bytesAreBase64: true } };
    const r = await fitProvider.run([backend.fromImage(noise(800, 800))], resolveParams(fitProvider), ctxWith(backend, [tiny]));
    const enc = r.frames[0].meta.encoded!;
    expect(enc.format).toBe('jpeg');
    expect(Math.ceil(enc.bytes.length / 3) * 4).toBeLessThanOrEqual(60_000);
  });

  it('stitches neighbours when there are more images than the provider takes', async () => {
    const backend = new MemoryBackend(sharpCodec);
    const release = vi.spyOn(backend, 'release');
    const two: ProviderProfile = { id: 'two', name: 'Two', limits: { maxImages: 2, maxLongSide: 1000 } };
    const inputs = [1, 2, 3, 4, 5].map((i) => backend.fromImage(noise(300, 200, i)));
    const r = await fitProvider.run(inputs, resolveParams(fitProvider), ctxWith(backend, [two]));
    expect(r.frames).toHaveLength(2);
    expect(r.report!.warnings).toEqual([expect.stringContaining('Stitched 5 images into 2')]);
    // Inputs are never released; only intermediates the tool dropped.
    for (const [f] of release.mock.calls) expect(inputs.map((x) => x.id)).not.toContain(f.id);
    for (const f of r.frames) expect(release.mock.calls.map(([x]) => x.id)).not.toContain(f.id);
  });

  it('keeps all images with a warning when asked to', async () => {
    const backend = new MemoryBackend(sharpCodec);
    const two: ProviderProfile = { id: 'two', name: 'Two', limits: { maxImages: 2 } };
    const inputs = [1, 2, 3].map((i) => backend.fromImage(noise(100, 100, i)));
    const r = await fitProvider.run(inputs, resolveParams(fitProvider, { tooMany: 'keep' }), ctxWith(backend, [two]));
    expect(r.frames).toHaveLength(3);
    expect(r.frames[0].meta.notes).toEqual([expect.stringContaining('3 images')]);
  });

  it('falls back from a format the provider rejects', async () => {
    const backend = new MemoryBackend(sharpCodec);
    const jpg: ProviderProfile = { id: 'jpg', name: 'JPEG only', limits: { formats: ['jpeg'] } };
    const r = await fitProvider.run([backend.fromImage(noise(100, 100))], resolveParams(fitProvider, { format: 'webp' }), ctxWith(backend, [jpg]));
    expect(r.frames[0].meta.encoded!.format).toBe('jpeg');
  });

  it('releases frames it made, but never inputs, when fitting fails', async () => {
    const backend = new MemoryBackend(sharpCodec);
    const release = vi.spyOn(backend, 'release');
    // PNG only, with a byte cap no image can reach: compression must fail.
    const impossible: ProviderProfile = { id: 'x', name: 'Impossible', limits: { maxImages: 1, maxBytes: 10, formats: ['png'] } };
    const inputs = [1, 2].map((i) => backend.fromImage(noise(200, 200, i)));
    await expect(fitProvider.run(inputs, resolveParams(fitProvider), ctxWith(backend, [impossible]))).rejects.toThrow();
    const released = release.mock.calls.map(([f]) => f.id);
    expect(released.length).toBeGreaterThan(0); // at least the stitched frame
    for (const f of inputs) expect(released).not.toContain(f.id);
  });

  it('fails clearly without a known provider', async () => {
    const backend = new MemoryBackend(sharpCodec);
    await expect(fitProvider.run([backend.fromImage(noise(10, 10))], resolveParams(fitProvider, { provider: 'gone' }), ctxWith(backend, [byId('claude-app')]))).rejects.toThrow(/unknown provider/);
  });
});

describe('share preset end to end', () => {
  it('runs the default share preset on a tall screenshot with the store’s settings', async () => {
    const backend = new MemoryBackend(sharpCodec);
    const store = new SettingsStore(memoryStorage());
    await store.load();
    store.setUseText(false);
    const input = await backend.load(path.join(SCREENS, 'chat.png'));
    const r = await runPipeline(store.sharePreset().steps, [input], { backend, ...store.runOptions() });
    expect(r.frames).toHaveLength(1);
    const f = r.frames[0];
    const aspect = f.width / f.height;
    expect(aspect).toBeGreaterThan(0.5);
    expect(aspect).toBeLessThan(2);
    expect(Math.max(f.width, f.height)).toBeLessThanOrEqual(2576);
    expect(f.meta.encoded!.bytes.length).toBeLessThanOrEqual(10 * MB);
  });
});
