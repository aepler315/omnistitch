/** The share flow: inbox, processing, cancelling and cleanup. */
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createImage, defineTool, MemoryBackend, PipelineAborted, runPipeline, ToolRegistry, type Codec, type EncodedImage } from '../src/engine';
import { describeOutput, describeProgress, formatBytes } from '../src/run/format';
import { inbox } from '../src/run/inbox';
import { processImages, type Progress } from '../src/run/processImages';
import { memoryStorage, SettingsStore } from '../src/settings';
import { SCREENS, sharpCodec } from './helpers';

const codec: Codec = {
  decode: async (uri) => {
    if (uri === 'broken') throw new Error('Could not decode');
    return createImage(200, 100, [255, 255, 255, 255]);
  },
  encode: async (img) => new Uint8Array(img.width),
};

/** Backend that knows how many frames are still held. */
function tracked(c: Codec = codec) {
  const backend = new MemoryBackend(c);
  const held = () => (backend as unknown as { store: Map<string, unknown> }).store.size;
  return { backend, held };
}

const half = { tool: 'resize', params: { maxLongSide: 0, scale: 0.5 } };

describe('processImages', () => {
  it('runs the default share preset on a real screenshot and frees every frame', async () => {
    const store = new SettingsStore(memoryStorage());
    await store.load();
    const { backend, held } = tracked(sharpCodec);
    const saved: EncodedImage[] = [];
    const seen: Progress[] = [];
    const out = await processImages([path.join(SCREENS, 'article.png')], store.sharePreset(), {
      backend,
      ...store.runOptions(),
      save: async (e) => `out-${saved.push(e)}`,
      onProgress: (p) => void seen.push(p),
    });
    expect(out).toHaveLength(1);
    expect(out[0].uri).toBe('out-1');
    expect(out[0].bytes).toBe(saved[0].bytes.length);
    expect(out[0].width / out[0].height).toBeGreaterThan(0.6);
    expect(out[0].width / out[0].height).toBeLessThan(1.6);
    expect(seen.map((p) => p.phase)).toEqual(['load', 'step', 'step', 'step', 'save']);
    expect(held()).toBe(0);
  });

  it('encodes PNG when the preset has no output step, and frees frames that pass through', async () => {
    const { backend, held } = tracked();
    const out = await processImages(['a', 'b'], { id: 'x', name: 'x', steps: [{ tool: 'slice', params: { mode: 'count', count: 1 } }] }, { backend, save: async (_e, i, n) => `${i}/${n}` });
    expect(out.map((o) => [o.uri, o.format, o.width])).toEqual([['0/2', 'png', 200], ['1/2', 'png', 200]]);
    expect(held()).toBe(0);
  });

  it('frees frames when an image cannot be opened or saving fails', async () => {
    const { backend, held } = tracked();
    const preset = { id: 'x', name: 'x', steps: [half] };
    await expect(processImages(['a', 'broken'], preset, { backend, save: async () => '' })).rejects.toThrow('Could not decode');
    expect(held()).toBe(0);
    await expect(processImages(['a'], preset, { backend, save: () => Promise.reject(new Error('disk full')) })).rejects.toThrow('disk full');
    expect(held()).toBe(0);
  });

  it('stops between steps when aborted, saves nothing and frees frames', async () => {
    const { backend, held } = tracked();
    const signal = { aborted: false };
    const save = vi.fn(async () => '');
    const run = processImages(['a'], { id: 'x', name: 'x', steps: [half, half] }, {
      backend,
      signal,
      save,
      onProgress: (p) => {
        if (p.phase === 'step' && p.index === 1) signal.aborted = true;
      },
    });
    await expect(run).rejects.toBeInstanceOf(PipelineAborted);
    expect(save).not.toHaveBeenCalled();
    expect(held()).toBe(0);
  });
});

describe('runPipeline failures', () => {
  it('releases its own frames, including a half-finished step, but not the inputs', async () => {
    const { backend, held } = tracked();
    let calls = 0;
    const flaky = defineTool({
      id: 'flaky',
      name: 'Flaky',
      description: '',
      category: 'size',
      arity: 'each',
      params: [],
      async run() {
        if (++calls === 2) throw new Error('boom');
        return { frames: [backend.fromImage(createImage(5, 5, [0, 0, 0, 255]))] };
      },
    });
    const inputs = [backend.fromImage(createImage(10, 10, [0, 0, 0, 255])), backend.fromImage(createImage(10, 10, [0, 0, 0, 255]))];
    await expect(runPipeline([{ tool: 'flaky' }], inputs, { backend, registry: new ToolRegistry().register(flaky) })).rejects.toThrow('boom');
    expect(held()).toBe(2);
    for (const f of inputs) expect(backend.pixelsOf(f)).toBeTruthy();
  });
});

const images = (...uris: string[]) => ({ kind: 'images' as const, uris });

describe('inbox', () => {
  beforeEach(() => inbox.put(images('reset')));

  it('gives the same images a new id each time', () => {
    inbox.put(images('a'));
    const first = inbox.get()!.id;
    inbox.put(images('a'));
    expect(inbox.get()!.id).not.toBe(first);
  });

  it('goes from receiving to ready, and reports empty shares and failures', async () => {
    const p = inbox.receive(async () => images('a'));
    expect(inbox.get()).toMatchObject({ status: 'receiving' });
    await p;
    expect(inbox.get()).toMatchObject({ status: 'ready', uris: ['a'] });
    await inbox.receive(async () => images());
    expect(inbox.get()).toMatchObject({ status: 'error', message: 'No images or videos were shared.' });
    await inbox.receive(async () => Promise.reject(new Error('gone')));
    expect(inbox.get()).toMatchObject({ status: 'error', message: 'gone' });
  });

  it('ignores a slow delivery once a newer one arrived', async () => {
    let finish!: (v: ReturnType<typeof images>) => void;
    const slow = inbox.receive(() => new Promise((r) => (finish = r)));
    inbox.put(images('new'));
    finish(images('old'));
    await slow;
    expect(inbox.get()).toMatchObject({ uris: ['new'] });
  });
});

describe('format', () => {
  it('describes sizes and progress', () => {
    expect([formatBytes(900), formatBytes(2048), formatBytes(1.5 * 1024 * 1024)]).toEqual(['900 B', '2 KB', '1.5 MB']);
    expect(describeOutput({ uri: '', width: 10, height: 20, bytes: 2048, format: 'jpeg', notes: [] })).toBe('10 × 20 · JPEG · 2 KB');
    expect(describeProgress({ phase: 'load', index: 1, count: 3 })).toBe('Opening image 2 of 3…');
    expect(describeProgress({ phase: 'step', index: 0, count: 3, name: 'Make square' })).toBe('Make square (step 1 of 3)…');
  });
});
