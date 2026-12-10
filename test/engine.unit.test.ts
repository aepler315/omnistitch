import { describe, expect, it } from 'vitest';
import {
  analyzeCuts,
  chooseCuts,
  computeRowProfile,
  createImage,
  fillRect,
  fitSize,
  linearPartition,
  renderPlan,
  resolveParams,
  squarify,
  transposePlan,
  validatePlan,
  type RgbaImage,
} from '../src/engine';

/** A fake "screenshot": white page with black text-like bars separated by gaps. */
function barsImage(width: number, lineH: number, gap: number, lines: number, color: [number, number, number, number] = [255, 255, 255, 255]): RgbaImage {
  const h = lines * (lineH + gap) + gap;
  const img = createImage(width, h, color);
  for (let i = 0; i < lines; i++) {
    const y = gap + i * (lineH + gap);
    // Words: dashes of ink with spaces so rows are not solid.
    for (let x = 10; x < width - 10; x += 40) fillRect(img, { x, y, width: 16, height: lineH }, color[0] + color[1] + color[2] > 300 ? [20, 20, 20, 255] : [235, 235, 235, 255]);
  }
  return img;
}

describe('fitSize', () => {
  it('respects every limit and never upscales by default', () => {
    expect(fitSize(4000, 3000, { maxLongSide: 2000 })).toEqual({ width: 2000, height: 1500 });
    expect(fitSize(1000, 500, { maxLongSide: 2000 })).toEqual({ width: 1000, height: 500 });
    expect(fitSize(1000, 500, { maxLongSide: 2000, allowUpscale: true })).toEqual({ width: 2000, height: 1000 });
    const mp = fitSize(4032, 3024, { maxMegapixels: 1.15 });
    expect(mp.width * mp.height).toBeLessThanOrEqual(1.15e6);
    expect(fitSize(1000, 8000, { maxWidth: 800, maxHeight: 4000 })).toEqual({ width: 500, height: 4000 });
  });
});

describe('linearPartition', () => {
  it('keeps order and balances sums', () => {
    expect(linearPartition([1, 1, 1, 1], 2)).toEqual([[0, 1], [2, 3]]);
    expect(linearPartition([3, 1, 1, 1], 2)).toEqual([[0], [1, 2, 3]]);
    expect(linearPartition([1, 2], 5)).toEqual([[0], [1]]);
  });
});

describe('plans', () => {
  it('transposes back and forth', () => {
    const plan = { width: 10, height: 20, background: [0, 0, 0, 255] as [number, number, number, number], fills: [], blits: [{ input: 0, src: { x: 1, y: 2, width: 3, height: 4 }, dst: { x: 5, y: 6, width: 3, height: 4 } }] };
    expect(transposePlan(transposePlan(plan))).toEqual(plan);
  });
  it('rejects blits outside the input', () => {
    const plan = { width: 10, height: 10, background: [0, 0, 0, 255] as [number, number, number, number], fills: [], blits: [{ input: 0, src: { x: 0, y: 0, width: 11, height: 1 }, dst: { x: 0, y: 0, width: 1, height: 1 } }] };
    expect(() => validatePlan(plan, [{ width: 10, height: 10 }])).toThrow();
  });
  it('renders downscales by area averaging', () => {
    const img = createImage(2, 2, [0, 0, 0, 255]);
    fillRect(img, { x: 0, y: 0, width: 1, height: 2 }, [255, 255, 255, 255]);
    const out = renderPlan({ width: 1, height: 1, background: [0, 0, 0, 0], fills: [], blits: [{ input: 0, src: { x: 0, y: 0, width: 2, height: 2 }, dst: { x: 0, y: 0, width: 1, height: 1 } }] }, [img]);
    expect(out.data[0]).toBeGreaterThan(120);
    expect(out.data[0]).toBeLessThan(135);
  });
});

describe('resolveParams', () => {
  it('fills defaults, clamps and rejects unknown keys', () => {
    const p = resolveParams(squarify, { maxColumns: 99 });
    expect(p.maxColumns).toBe(20);
    expect(p.targetAspect).toBe(1);
    expect(() => resolveParams(squarify, { nope: 1 })).toThrow();
  });
});

describe('row profile and cuts', () => {
  it('finds gaps between text lines on light and dark backgrounds', () => {
    for (const bg of [[255, 255, 255, 255], [28, 28, 30, 255], [10, 132, 255, 255]] as [number, number, number, number][]) {
      const img = barsImage(600, 30, 14, 20, bg);
      const prof = computeRowProfile(img);
      expect(prof.blank[5]).toBe(1); // inside the first gap
      expect(prof.blank[14 + 15]).toBe(0); // middle of first line
      const a = analyzeCuts(prof);
      const gaps = a.candidates.filter((c) => c.kind === 'gap');
      expect(gaps.length).toBeGreaterThanOrEqual(19); // every interior gap (edge margins may add 2)
    }
  });

  it('ignores long vertical borders', () => {
    const img = barsImage(600, 30, 14, 20);
    fillRect(img, { x: 2, y: 0, width: 3, height: img.height }, [0, 0, 0, 255]);
    fillRect(img, { x: 595, y: 0, width: 3, height: img.height }, [0, 0, 0, 255]);
    const prof = computeRowProfile(img);
    expect(prof.blank[5]).toBe(1);
  });

  it('never cuts through OCR text even when there are no blank rows', () => {
    // A noisy picture with no clean rows; OCR says lines are at fixed spots.
    const img = createImage(400, 1200);
    let s = 1;
    for (let i = 0; i < img.data.length; i++) img.data[i] = (i & 3) === 3 ? 255 : (s = (s * 16807) % 2147483647) & 255;
    const lines = Array.from({ length: 30 }, (_, i) => ({ box: { x: 10, y: 10 + i * 40, width: 300, height: 28 } }));
    const a = analyzeCuts(computeRowProfile(img), { textLines: lines });
    const choice = chooseCuts(a, 3)!;
    expect(choice.cuts).toHaveLength(2);
    for (const c of choice.cuts) {
      expect(c.kind).toBe('fallback');
      for (const l of lines) expect(c.y <= l.box.y || c.y >= l.box.y + l.box.height).toBe(true);
    }
  });
});
