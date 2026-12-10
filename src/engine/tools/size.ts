/** Basic size tools: resize, crop, trim borders, collapse whitespace. */
import { analyzeFrame } from '../analysis/frameAnalysis';
import { pack, runsOf } from '../analysis/rowProfile';
import { transposePlan } from '../core/plan';
import type { CompositionPlan, Frame, Rect } from '../core/types';
import type { Backend } from '../backends/backend';
import { defineTool } from './types';

export interface SizeLimits {
  maxWidth?: number;
  maxHeight?: number;
  maxLongSide?: number;
  maxMegapixels?: number;
  scale?: number;
  allowUpscale?: boolean;
}

/** Largest size within all limits, keeping aspect ratio. 0/undefined limits are ignored. */
export function fitSize(width: number, height: number, l: SizeLimits): { width: number; height: number } {
  const hasLimit = !!(l.maxWidth || l.maxHeight || l.maxLongSide || l.maxMegapixels);
  let s = l.scale && l.scale > 0 ? l.scale : l.allowUpscale && hasLimit ? Infinity : 1;
  if (l.maxWidth) s = Math.min(s, l.maxWidth / width);
  if (l.maxHeight) s = Math.min(s, l.maxHeight / height);
  if (l.maxLongSide) s = Math.min(s, l.maxLongSide / Math.max(width, height));
  if (l.maxMegapixels) s = Math.min(s, Math.sqrt((l.maxMegapixels * 1e6) / (width * height)));
  if (!l.allowUpscale) s = Math.min(s, 1);
  let w = Math.max(1, Math.floor(width * s + 1e-9));
  let h = Math.max(1, Math.floor(height * s + 1e-9));
  // Floor may still exceed a megapixel cap by rounding; nudge down.
  while (l.maxMegapixels && w * h > l.maxMegapixels * 1e6 && w > 1 && h > 1) {
    if (w >= h) w--;
    else h--;
  }
  return { width: w, height: h };
}

export async function resizeFrame(backend: Backend, frame: Frame, width: number, height: number): Promise<Frame> {
  if (width === frame.width && height === frame.height) return frame;
  return backend.render(
    {
      width,
      height,
      background: [0, 0, 0, 0],
      fills: [],
      blits: [{ input: 0, src: { x: 0, y: 0, width: frame.width, height: frame.height }, dst: { x: 0, y: 0, width, height } }],
    },
    [frame],
  );
}

export async function cropFrame(backend: Backend, frame: Frame, r: Rect): Promise<Frame> {
  if (r.x === 0 && r.y === 0 && r.width === frame.width && r.height === frame.height) return frame;
  return backend.render(
    { width: r.width, height: r.height, background: [0, 0, 0, 0], fills: [], blits: [{ input: 0, src: r, dst: { x: 0, y: 0, width: r.width, height: r.height } }] },
    [frame],
  );
}

export const resize = defineTool<{
  maxWidth: number;
  maxHeight: number;
  maxLongSide: number;
  maxMegapixels: number;
  scale: number;
  allowUpscale: boolean;
}>({
  id: 'resize',
  name: 'Resize',
  description: 'Scales the image down to fit width, height, long-side or megapixel limits, keeping its shape.',
  category: 'size',
  arity: 'each',
  params: [
    { key: 'maxWidth', label: 'Max width (0 = none)', type: 'integer', default: 0, min: 0, max: 100000, unit: 'px' },
    { key: 'maxHeight', label: 'Max height (0 = none)', type: 'integer', default: 0, min: 0, max: 100000, unit: 'px' },
    { key: 'maxLongSide', label: 'Max long side (0 = none)', type: 'integer', default: 2048, min: 0, max: 100000, unit: 'px' },
    { key: 'maxMegapixels', label: 'Max megapixels (0 = none)', type: 'number', default: 0, min: 0, max: 500, step: 0.1, unit: 'MP' },
    { key: 'scale', label: 'Scale', type: 'number', default: 1, min: 0.01, max: 8, step: 0.05 },
    { key: 'allowUpscale', label: 'Allow upscaling', type: 'boolean', default: false },
  ],
  async run([frame], p, ctx) {
    const size = fitSize(frame.width, frame.height, p);
    const out = await resizeFrame(ctx.backend, frame, size.width, size.height);
    return { frames: [out], report: { from: [frame.width, frame.height], to: [out.width, out.height] } };
  },
});

export const crop = defineTool<{ x: number; y: number; width: number; height: number; unit: 'px' | 'percent' }>({
  id: 'crop',
  name: 'Crop',
  description: 'Keeps a rectangle of the image, in pixels or percent.',
  category: 'size',
  arity: 'each',
  params: [
    { key: 'unit', label: 'Unit', type: 'enum', default: 'percent', options: [{ value: 'percent', label: '%' }, { value: 'px', label: 'px' }] },
    { key: 'x', label: 'Left', type: 'number', default: 0, min: 0 },
    { key: 'y', label: 'Top', type: 'number', default: 0, min: 0 },
    { key: 'width', label: 'Width', type: 'number', default: 100, min: 0 },
    { key: 'height', label: 'Height', type: 'number', default: 100, min: 0 },
  ],
  async run([frame], p, ctx) {
    const fx = p.unit === 'percent' ? frame.width / 100 : 1;
    const fy = p.unit === 'percent' ? frame.height / 100 : 1;
    const x = Math.min(frame.width - 1, Math.round(p.x * fx));
    const y = Math.min(frame.height - 1, Math.round(p.y * fy));
    const r = { x, y, width: Math.max(1, Math.min(frame.width - x, Math.round(p.width * fx))), height: Math.max(1, Math.min(frame.height - y, Math.round(p.height * fy))) };
    return { frames: [await cropFrame(ctx.backend, frame, r)], report: { rect: r } };
  },
});

export const trim = defineTool<{ padding: number }>({
  id: 'trim',
  name: 'Trim borders',
  description: 'Removes plain-colour borders around the content.',
  category: 'smart',
  arity: 'each',
  params: [{ key: 'padding', label: 'Keep padding', type: 'integer', default: 8, min: 0, max: 500, unit: 'px' }],
  async run([frame], p, ctx) {
    const noText = { ...ctx, useText: false };
    // Keep every mark: border-line removal would erase short content in the transposed pass.
    const keepAll = { longRun: Infinity };
    const rows = (await analyzeFrame(frame, noText, false, keepAll)).profile;
    const cols = (await analyzeFrame(frame, noText, true, keepAll)).profile;
    const lead = (pr: typeof rows) => {
      let i = 0;
      while (i < pr.height && pr.blank[i] && pr.bg[i] === pr.bg[0]) i++;
      return i;
    };
    const tail = (pr: typeof rows) => {
      let i = pr.height - 1;
      while (i >= 0 && pr.blank[i] && pr.bg[i] === pr.bg[pr.height - 1]) i--;
      return pr.height - 1 - i;
    };
    const top = lead(rows);
    if (top >= frame.height) return { frames: [frame], report: { empty: true } };
    const bottom = tail(rows);
    let left = lead(cols);
    let right = tail(cols);
    if (left >= frame.width) {
      // Columns look empty (e.g. content too faint after downscaling): keep full width.
      left = 0;
      right = 0;
    }
    const x = Math.max(0, left - p.padding);
    const y = Math.max(0, top - p.padding);
    const r = { x, y, width: Math.min(frame.width, frame.width - right + p.padding) - x, height: Math.min(frame.height, frame.height - bottom + p.padding) - y };
    return { frames: [await cropFrame(ctx.backend, frame, r)], report: { rect: r } };
  },
});

export const collapseWhitespace = defineTool<{ maxGap: number; direction: 'vertical' | 'horizontal' }>({
  id: 'collapseWhitespace',
  name: 'Shrink empty space',
  description: 'Shortens large empty gaps between content so the useful part fills more of the image.',
  category: 'smart',
  arity: 'each',
  params: [
    { key: 'maxGap', label: 'Max gap (0 = auto, 3% of width)', type: 'integer', default: 0, min: 0, max: 5000, unit: 'px' },
    { key: 'direction', label: 'Direction', type: 'enum', default: 'vertical', options: [{ value: 'vertical', label: 'Vertical gaps' }, { value: 'horizontal', label: 'Horizontal gaps' }] },
  ],
  async run([frame], p, ctx) {
    const t = p.direction === 'horizontal';
    // Destructive: never treat any mark as a removable border here.
    const a = await analyzeFrame(frame, { ...ctx, useText: false }, t, { longRun: Infinity });
    const pr = a.profile;
    const maxGap = p.maxGap > 0 ? p.maxGap : Math.max(8, Math.round(a.width * 0.03));
    // Only collapse runs of page background (not flat areas inside photos).
    const pageBg = new Set(pr.pageBackgrounds.slice(0, 3).map(pack));
    const mask = new Uint8Array(pr.height);
    for (let y = 0; y < pr.height; y++) mask[y] = pr.blank[y] && pageBg.has(pr.bg[y]) ? 1 : 0;
    const keep: [number, number][] = [];
    let cursor = 0;
    let removed = 0;
    for (const run of runsOf(mask, maxGap + 1)) {
      const half = Math.floor(maxGap / 2);
      keep.push([cursor, run.start + half]);
      cursor = run.end - (maxGap - half);
      removed += run.end - run.start - maxGap;
    }
    keep.push([cursor, pr.height]);
    if (removed === 0) return { frames: [frame], report: { removed: 0 } };
    const total = keep.reduce((s, [a0, b0]) => s + b0 - a0, 0);
    let plan: CompositionPlan = { width: a.width, height: total, background: [0, 0, 0, 0], fills: [], blits: [] };
    let y = 0;
    for (const [s, e] of keep) {
      if (e <= s) continue;
      plan.blits.push({ input: 0, src: { x: 0, y: s, width: a.width, height: e - s }, dst: { x: 0, y, width: a.width, height: e - s } });
      y += e - s;
    }
    if (t) {
      plan = transposePlan(plan);
    }
    const out = await ctx.backend.render(plan, [frame]);
    return { frames: [out], report: { removed, from: pr.height, to: total } };
  },
});
