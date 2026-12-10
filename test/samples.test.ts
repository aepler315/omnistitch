/**
 * End-to-end tests on rendered sample screenshots (test/fixtures/screens,
 * regenerate with `npm run samples`). Ground-truth text boxes come from the
 * DOM, and a fake OCR built from them stands in for Apple Vision / ML Kit.
 */
import path from 'node:path';
import fs from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  createImage,
  defaultPresets,
  fillRect,
  resolveParams,
  runPipeline,
  slice,
  squarify,
  stitch,
  collapseWhitespace,
  compress,
  type Frame,
  type TextLine,
  type ToolContext,
} from '../src/engine';
import { fixtureBackend, loadFragments, save, SCREENS, violations, OUT } from './helpers';

const TALL = ['chat', 'article', 'settings', 'dense', 'overlay', 'article-2x'];
const frags: Record<string, TextLine[]> = {};
const uri = (n: string) => path.join(SCREENS, `${n}.png`);
for (const n of [...TALL, 'timeline']) frags[uri(n)] = loadFragments(n);
const backend = fixtureBackend(frags);
const ctx = (useText = true): ToolContext => ({ backend, useText, analysisWidth: 720 });
const frames: Record<string, Frame> = {};
const summary: Record<string, unknown>[] = [];

beforeAll(async () => {
  for (const n of [...TALL, 'timeline']) frames[n] = await backend.load(uri(n));
});

describe('squarify on sample screenshots (with OCR)', () => {
  for (const name of TALL) {
    it(`${name}: near-square, no cut through text`, async () => {
      const f = frames[name];
      const t0 = Date.now();
      const r = await squarify.run([f], resolveParams(squarify), ctx(true));
      const ms = Date.now() - t0;
      const out = r.frames[0];
      const cuts = (r.report!.cuts as { y: number; kind: string }[]);
      const bad = violations(cuts.map((c) => c.y), loadFragments(name));
      const aspect = out.width / out.height;
      summary.push({ name, input: `${f.width}x${f.height}`, output: `${out.width}x${out.height}`, aspect: aspect.toFixed(2), columns: r.report!.columns, cutKinds: cuts.map((c) => c.kind).join(','), violations: bad.length, ms });
      await save(backend, out, `squarify-${name}.png`);
      expect(bad).toEqual([]);
      expect(Math.abs(Math.log(aspect))).toBeLessThan(Math.abs(Math.log(f.width / f.height)));
      expect(aspect).toBeGreaterThan(0.55);
      expect(aspect).toBeLessThan(1.8);
    });
  }
});

describe('pixel analysis alone (no OCR)', () => {
  for (const name of ['chat', 'article', 'settings', 'dense', 'article-2x']) {
    it(`${name}: blank-row detection alone avoids text`, async () => {
      const r = await squarify.run([frames[name]], resolveParams(squarify), ctx(false));
      const cuts = (r.report!.cuts as { y: number }[]).map((c) => c.y);
      expect(violations(cuts, loadFragments(name))).toEqual([]);
    });
  }
  it('overlay (text on gradients): report how pixel-only does', async () => {
    const r = await squarify.run([frames.overlay], resolveParams(squarify), ctx(false));
    const cuts = (r.report!.cuts as { y: number }[]).map((c) => c.y);
    summary.push({ name: 'overlay (no OCR)', violations: violations(cuts, loadFragments('overlay')).length, cutKinds: (r.report!.cuts as { kind: string }[]).map((c) => c.kind).join(',') });
  });
});

describe('other tools', () => {
  it('squarify joins consecutive screenshots into one strip', async () => {
    // Split the article at a gap into two "screenshots", then squarify both together.
    const a = frames.article;
    const lines = loadFragments('article');
    let split = Math.round(a.height * 0.45);
    while (violations([split], lines).length) split++;
    const top = await backend.render({ width: a.width, height: split, background: [0, 0, 0, 0], fills: [], blits: [{ input: 0, src: { x: 0, y: 0, width: a.width, height: split }, dst: { x: 0, y: 0, width: a.width, height: split } }] }, [a]);
    const bottom = await backend.render({ width: a.width, height: a.height - split, background: [0, 0, 0, 0], fills: [], blits: [{ input: 0, src: { x: 0, y: split, width: a.width, height: a.height - split }, dst: { x: 0, y: 0, width: a.width, height: a.height - split } }] }, [a]);
    top.meta.textLines = lines.filter((l) => l.box.y < split).map((l) => ({ box: { ...l.box } }));
    bottom.meta.textLines = lines.filter((l) => l.box.y >= split).map((l) => ({ box: { ...l.box, y: l.box.y - split } }));
    const r = await squarify.run([top, bottom], resolveParams(squarify), ctx(true));
    const cuts = (r.report!.cuts as { y: number }[]).map((c) => c.y);
    expect(violations(cuts, lines)).toEqual([]);
    const out = r.frames[0];
    expect(out.width / out.height).toBeGreaterThan(0.55);
    await save(backend, out, 'squarify-two-screenshots.png');
  });

  it('wide images are sliced into columns and stacked', async () => {
    const f = frames.timeline;
    const r = await squarify.run([f], resolveParams(squarify), ctx(true));
    expect(r.report!.transposed).toBe(true);
    // Cuts are x positions; check against the boxes transposed.
    const tLines = loadFragments('timeline').map((l) => ({ box: { x: l.box.y, y: l.box.x, width: l.box.height, height: l.box.width } }));
    const cuts = (r.report!.cuts as { y: number }[]).map((c) => c.y);
    expect(violations(cuts, tLines)).toEqual([]);
    const out = r.frames[0];
    expect(out.width / out.height).toBeGreaterThan(0.55);
    expect(out.width / out.height).toBeLessThan(1.8);
    await save(backend, out, 'squarify-timeline.png');
  });

  it('slice keeps every piece within the max aspect and never cuts text', async () => {
    const r = await slice.run([frames.article], resolveParams(slice, { mode: 'maxAspect', maxAspect: 1.5 }), ctx(true));
    expect(r.frames.length).toBeGreaterThan(5);
    for (const f of r.frames) expect(f.height / f.width).toBeLessThanOrEqual(1.5);
    const cuts = (r.report!.cuts as { y: number }[]).map((c) => c.y);
    expect(violations(cuts, loadFragments('article'))).toEqual([]);
  });

  it('collapseWhitespace shortens gaps without touching text', async () => {
    const r = await collapseWhitespace.run([frames.settings], resolveParams(collapseWhitespace), ctx(true));
    expect(r.report!.removed as number).toBeGreaterThan(0);
    expect(r.frames[0].height).toBeLessThan(frames.settings.height);
    await save(backend, r.frames[0], 'collapse-settings.png');
  });

  it('stitch puts photos of mixed shapes into a near-square image without upscaling', async () => {
    const sizes = [[1600, 1200], [900, 1600], [1920, 1080], [1080, 1920], [1200, 1200]];
    const photos = sizes.map(([w, h], i) => {
      const img = createImage(w, h, [40 * i, 120, 255 - 40 * i, 255]);
      fillRect(img, { x: w / 4, y: h / 4, width: w / 2, height: h / 2 }, [255, 255, 255, 255]);
      return backend.fromImage(img);
    });
    const r = await stitch.run(photos, resolveParams(stitch), ctx());
    const out = r.frames[0];
    const aspect = out.width / out.height;
    summary.push({ name: 'stitch 5 photos', output: `${out.width}x${out.height}`, aspect: aspect.toFixed(2), layout: r.report!.layout });
    expect(aspect).toBeGreaterThan(0.75);
    expect(aspect).toBeLessThan(1.34);
    await save(backend, out, 'stitch-photos.png');
  });

  it('compress meets a byte budget', async () => {
    const r = await compress.run([frames.article], resolveParams(compress, { format: 'jpeg', maxBytes: 300_000 }), ctx());
    expect(r.report!.bytes as number).toBeLessThanOrEqual(300_000);
    expect(r.frames[0].meta.encoded).toBeDefined();
  });

  it('default "Make square" preset runs end to end', async () => {
    const preset = defaultPresets.find((p) => p.id === 'square-screenshot')!;
    const r = await runPipeline(preset.steps, [frames.chat], { backend });
    const out = r.frames[0];
    expect(Math.max(out.width, out.height)).toBeLessThanOrEqual(2048);
    expect(out.meta.encoded?.format).toBe('png');
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, 'preset-chat.png'), out.meta.encoded!.bytes);
    fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify({ summary, preset: r.steps }, null, 2));
  });
});
