/** Regression tests for issues found in code review of the first engine PR. */
import { describe, expect, it, vi } from 'vitest';
import {
  compressFrame,
  createImage,
  fillRect,
  MemoryBackend,
  resolveParams,
  runPipeline,
  slice,
  stitch,
  trim,
  type ToolContext,
} from '../src/engine';

const white = (w: number, h: number) => createImage(w, h, [255, 255, 255, 255]);
const ctxFor = (backend: MemoryBackend): ToolContext => ({ backend, useText: true, analysisWidth: 720 });

describe('review fixes', () => {
  it('pipeline releases intermediate frames but never caller inputs or outputs', async () => {
    const backend = new MemoryBackend();
    const release = vi.spyOn(backend, 'release');
    const input = backend.fromImage(white(400, 400));
    const steps = [
      { tool: 'resize', params: { maxLongSide: 0, scale: 0.5 } },
      { tool: 'resize', params: { maxLongSide: 0, scale: 0.5 } },
    ];
    const r = await runPipeline(steps, [input], { backend });
    expect(release).toHaveBeenCalledTimes(1);
    const released = release.mock.calls[0][0];
    expect(released.id).not.toBe(input.id);
    expect(released.id).not.toBe(r.frames[0].id);
    expect(released.width).toBe(200);
  });

  it('trim keeps short content that the border filter would drop', async () => {
    const backend = new MemoryBackend();
    const img = white(400, 400);
    fillRect(img, { x: 100, y: 190, width: 200, height: 20 }, [0, 0, 0, 255]);
    const r = await trim.run([backend.fromImage(img)], resolveParams(trim), ctxFor(backend));
    expect(r.report!.rect).toEqual({ x: 92, y: 182, width: 216, height: 36 });
  });

  it('compress tries the minimum allowed scale before giving up', async () => {
    const backend = new MemoryBackend();
    backend.encode = async (f, format) => ({ format, bytes: new Uint8Array(f.width * f.height) });
    const frame = backend.fromImage(white(100, 100));
    const r = await compressFrame(backend, frame, { format: 'png', quality: 90, maxBytes: 950, minQuality: 50, allowDownscale: true, minScale: 0.3 });
    expect(r.frame.width).toBe(30);
    expect(r.encoded.bytes.length).toBeLessThanOrEqual(950);
  });

  it('stitch never picks a layout that drops images', async () => {
    const backend = new MemoryBackend();
    const frames = [32, 4000, 4000].map((s) => backend.fromImage(createImage(s, s, [200, 0, 0, 255])));
    const plans: { blits: { dst: { width: number } }[] }[] = [];
    const render = backend.render.bind(backend);
    backend.render = async (plan, inputs) => {
      plans.push(plan);
      return render(plan, inputs);
    };
    await stitch.run(frames, resolveParams(stitch), ctxFor(backend));
    expect(plans[0].blits).toHaveLength(3);
    for (const b of plans[0].blits) expect(b.dst.width).toBeGreaterThanOrEqual(1);
  });

  it('grid layout respects maxSide with fixed gutters and margins', async () => {
    const backend = new MemoryBackend();
    const frames = [0, 1].map(() => backend.fromImage(createImage(400, 400, [0, 0, 255, 255])));
    // Simulate 4000px inputs cheaply: sizes are what matter for planning.
    const big = frames.map((f) => ({ ...f, width: 4000, height: 4000 }));
    let size = { width: 0, height: 0 };
    backend.render = async (plan) => {
      size = { width: plan.width, height: plan.height };
      return backend.fromImage(createImage(1, 1));
    };
    await stitch.run(big, resolveParams(stitch, { layout: 'grid', maxSide: 1000, gutter: 100, margin: 100 }), ctxFor(backend));
    expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(1000);
  });

  it('OCR protection survives horizontal slicing of wide images', async () => {
    const backend = new MemoryBackend(undefined, async () => [{ box: { x: 750, y: 120, width: 500, height: 30 } }]);
    const r = await slice.run([backend.fromImage(white(2000, 300))], resolveParams(slice, { mode: 'count', count: 2, direction: 'horizontal' }), ctxFor(backend));
    const [cut] = r.report!.cuts as { y: number }[];
    expect(cut.y <= 750 || cut.y >= 1250).toBe(true);
  });

  it('long blank stretches can hold several cuts', async () => {
    const backend = new MemoryBackend();
    const r = await slice.run([backend.fromImage(white(400, 4000))], resolveParams(slice, { mode: 'maxHeight', maxHeight: 1000 }), ctxFor(backend));
    expect(r.frames).toHaveLength(4);
    for (const f of r.frames) expect(f.height).toBeLessThanOrEqual(1000);
  });
});

describe('review fixes, round 2', () => {
  it('collapseWhitespace and the row profile keep tall solid objects', async () => {
    const { collapseWhitespace, computeRowProfile } = await import('../src/engine');
    const backend = new MemoryBackend();
    const img = white(400, 600);
    fillRect(img, { x: 150, y: 150, width: 100, height: 300 }, [0, 0, 0, 255]);
    const prof = computeRowProfile(img);
    expect(prof.blank[300]).toBe(0);
    const r = await collapseWhitespace.run([backend.fromImage(img)], resolveParams(collapseWhitespace), ctxFor(backend));
    const out = backend.pixelsOf(r.frames[0]);
    expect(out.height).toBeGreaterThanOrEqual(300);
    // Centre of the output is still the black rectangle.
    const o = (Math.floor(out.height / 2) * out.width + 200) * 4;
    expect(out.data[o]).toBe(0);
  });
});

describe('review fixes, round 3', () => {
  it('fitLimits releases its internal resize when compression replaces it', async () => {
    const { fitLimits } = await import('../src/engine');
    const backend = new MemoryBackend();
    backend.encode = async (f, format) => ({ format, bytes: new Uint8Array(f.width * f.height) });
    const release = vi.spyOn(backend, 'release');
    const input = backend.fromImage(white(100, 100));
    const r = await fitLimits.run([input], resolveParams(fitLimits, { maxWidth: 80, format: 'png', maxBytes: 2000 }), ctxFor(backend));
    const released = release.mock.calls.map((c) => c[0]);
    expect(released.some((f) => f.width === 80)).toBe(true);
    expect(released.every((f) => f.id !== input.id && f.id !== r.frames[0].id)).toBe(true);
  });
});
