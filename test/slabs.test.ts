/** Hiding solid slabs to reach the target shape ("Make square" → Hide solid areas). */
import { describe, expect, it } from 'vitest';
import { createImage, fillRect, MemoryBackend, resolveParams, squarify, type RgbaImage, type Rgba, type ToolContext } from '../src/engine';

const BG: Rgba = [12, 16, 20, 255];
const backend = new MemoryBackend();
const ctx: ToolContext = { backend, useText: false, analysisWidth: 720 };
const run = async (img: RgbaImage, params: Record<string, unknown> = {}) => {
  const r = await squarify.run([backend.fromImage(img)], resolveParams(squarify, { divider: false, ...params }), ctx);
  return { report: r.report as any, img: backend.pixelsOf(r.frames[0]) };
};
const countColour = (img: RgbaImage, c: Rgba) => {
  let n = 0;
  for (let i = 0; i < img.data.length; i += 4) if (img.data[i] === c[0] && img.data[i + 1] === c[1] && img.data[i + 2] === c[2]) n++;
  return n;
};
/** Bars of distinct colours, `bar` rows each, with `gap` plain rows between them. */
const bars = (w: number, n: number, bar: number, gap: number) => {
  const img = createImage(w, n * (bar + gap), BG);
  const colours: Rgba[] = [];
  for (let i = 0; i < n; i++) {
    const c: Rgba = [80 + i * 8, 200, 255 - i * 8, 255];
    colours.push(c);
    fillRect(img, { x: 20, y: gap / 2 + i * (bar + gap), width: w - 60, height: bar }, c);
  }
  return { img, colours };
};

describe('hide solid areas', () => {
  it('hides just enough rows to get square, and no content', async () => {
    const { img, colours } = bars(400, 10, 60, 160);
    const { report, img: out } = await run(img, { columns: 2 });
    expect(Math.abs(out.width / out.height - 1)).toBeLessThan(0.02);
    expect(report.hidden.rows).toBeGreaterThan(0);
    // 1100 rows per column before; only the excess over the ideal height may go.
    expect(report.hidden.rows).toBeLessThanOrEqual(2 * Math.ceil(1100 - out.width) + 4);
    for (const c of colours) expect(countColour(out, c)).toBe(340 * 60);
  });

  it('leaves the picture alone when switched off, or when it already fits', async () => {
    const { img } = bars(400, 10, 60, 160);
    expect((await run(img, { columns: 2, hideSolid: false })).report.hidden).toEqual({ rows: 0, columns: 0 });
    const square = await run(bars(400, 4, 60, 40).img, { columns: 1 });
    expect(square.report.unchanged).toBe(true);
  });

  it('keeps a gap between content even when square is out of reach', async () => {
    const { img, colours } = bars(400, 20, 120, 60);
    const { img: out } = await run(img, { columns: 1 });
    const min = Math.max(4, Math.round(400 * 0.008));
    expect(out.height).toBeGreaterThanOrEqual(20 * 120 + 19 * min);
    for (const c of colours) expect(countColour(out, c)).toBe(340 * 120);
  });

  it('hides columns when the layout is too wide', async () => {
    // A narrow block with wide empty sides, only a little taller than wide.
    const img = createImage(1000, 1010, BG);
    for (let y = 0; y < 1010; y += 101) fillRect(img, { x: 400, y, width: 200, height: 90 }, [200, 60, 60, 255]);
    const { report, img: out } = await run(img, { columns: 1, targetAspect: 0.5 });
    expect(report.hidden.columns).toBeGreaterThan(400);
    expect(Math.abs(out.width / out.height - 0.5)).toBeLessThan(0.02);
    expect(countColour(out, [200, 60, 60, 255])).toBe(200 * 90 * 10);
  });

  it('swaps rows and columns for wide images', async () => {
    const img = createImage(2200, 400, BG);
    for (let i = 0; i < 10; i++) fillRect(img, { x: 80 + i * 220, y: 20, width: 60, height: 340 }, [90, 200, 90, 255]);
    const { report, img: out } = await run(img, { columns: 2 });
    expect(report.transposed).toBe(true);
    expect(report.hidden.columns).toBeGreaterThan(0);
    expect(Math.abs(out.width / out.height - 1)).toBeLessThan(0.02);
    expect(countColour(out, [90, 200, 90, 255])).toBe(10 * 60 * 340);
  });

  it('does not treat gradients as slabs', async () => {
    const img = createImage(300, 1200, BG);
    for (let y = 0; y < 1200; y++) fillRect(img, { x: 0, y, width: 300, height: 1 }, [Math.floor(y / 5), 60, 120, 255]);
    expect((await run(img, { columns: 1 })).report.hidden.rows).toBeLessThan(1200 * 0.9);
    // Every shade survives.
    const out = (await run(img, { columns: 1 })).img;
    const shades = new Set<number>();
    for (let y = 0; y < out.height; y++) shades.add(out.data[y * out.width * 4]);
    expect(shades.size).toBeGreaterThan(40);
  });

  it('joined screenshots: hides across both and keeps their order', async () => {
    const a = bars(400, 5, 60, 160);
    const b = bars(400, 5, 60, 160);
    const r = await squarify.run([backend.fromImage(a.img), backend.fromImage(b.img)], resolveParams(squarify, { columns: 2, divider: false }), ctx);
    const out = backend.pixelsOf(r.frames[0]);
    expect(Math.abs(out.width / out.height - 1)).toBeLessThan(0.02);
    for (const c of a.colours) expect(countColour(out, c)).toBe(2 * 340 * 60);
  });
});
