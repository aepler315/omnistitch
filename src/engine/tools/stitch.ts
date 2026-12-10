import { parseColor } from '../core/color';
import { transposePlan } from '../core/plan';
import type { CompositionPlan, Rgba } from '../core/types';
import { justifiedRows, linearPartition, type Size } from '../layout/justified';
import { defineTool } from './types';

export interface StitchParams extends Record<string, unknown> {
  layout: 'auto' | 'rows' | 'columns' | 'grid' | 'vertical' | 'horizontal';
  targetAspect: number;
  gutter: number;
  margin: number;
  background: string;
  maxSide: number;
  allowUpscale: boolean;
}

/** Combine several images into one, keeping order, as close to the target aspect as possible. */
export const stitch = defineTool<StitchParams>({
  id: 'stitch',
  name: 'Stitch',
  description: 'Combines several photos or screenshots into one image, keeping their order, as close to square as possible.',
  category: 'layout',
  arity: 'all',
  params: [
    {
      key: 'layout',
      label: 'Layout',
      type: 'enum',
      default: 'auto',
      options: [
        { value: 'auto', label: 'Auto (squarest)' },
        { value: 'rows', label: 'Justified rows' },
        { value: 'columns', label: 'Justified columns' },
        { value: 'grid', label: 'Uniform grid' },
        { value: 'vertical', label: 'One column' },
        { value: 'horizontal', label: 'One row' },
      ],
    },
    { key: 'targetAspect', label: 'Target aspect (width / height)', type: 'number', default: 1, min: 0.2, max: 5, step: 0.05 },
    { key: 'gutter', label: 'Gap (-1 = auto)', type: 'integer', default: -1, min: -1, max: 400, unit: 'px' },
    { key: 'margin', label: 'Outer margin', type: 'integer', default: 0, min: 0, max: 400, unit: 'px' },
    { key: 'background', label: 'Background', type: 'color', default: '#FFFFFF' },
    { key: 'maxSide', label: 'Max output side', type: 'integer', default: 8192, min: 256, max: 16384, unit: 'px' },
    { key: 'allowUpscale', label: 'Allow upscaling', type: 'boolean', default: false },
  ],
  async run(inputs, p, ctx) {
    if (inputs.length <= 1) return { frames: inputs };
    const sizes: Size[] = inputs.map((f) => ({ width: f.width, height: f.height }));
    const bg: Rgba = parseColor(p.background);
    const medianSide = [...sizes.map((s) => Math.min(s.width, s.height))].sort((a, b) => a - b)[Math.floor(sizes.length / 2)];
    const gutter = p.gutter >= 0 ? p.gutter : Math.max(4, Math.round(medianSide * 0.015));
    const opts = { gutter, margin: p.margin, background: bg, maxSide: p.maxSide, allowUpscale: p.allowUpscale };
    const n = inputs.length;

    const candidates: { plan: CompositionPlan; label: string; score: number }[] = [];
    const consider = (plan: CompositionPlan, label: string) => {
      const aspect = plan.width / plan.height;
      candidates.push({ plan, label, score: Math.abs(Math.log(aspect / p.targetAspect)) });
    };
    const rowsLayouts = (count: number[]) => {
      for (const r of count) {
        const groups = linearPartition(sizes.map((s) => s.width / s.height), r);
        const res = justifiedRows(sizes, groups, opts);
        if (res.feasible) consider(res.plan, `rows:${r}`);
      }
    };
    const colsLayouts = (count: number[]) => {
      const tSizes = sizes.map((s) => ({ width: s.height, height: s.width }));
      for (const c of count) {
        const groups = linearPartition(tSizes.map((s) => s.width / s.height), c);
        const res = justifiedRows(tSizes, groups, opts);
        if (res.feasible) consider(transposePlan(res.plan), `columns:${c}`);
      }
    };
    const all = Array.from({ length: n }, (_, i) => i + 1);
    switch (p.layout) {
      case 'auto':
        rowsLayouts(all);
        colsLayouts(all);
        break;
      case 'rows':
        rowsLayouts(all);
        break;
      case 'columns':
        colsLayouts(all);
        break;
      case 'vertical':
        rowsLayouts([n]);
        break;
      case 'horizontal':
        rowsLayouts([1]);
        break;
      case 'grid':
        for (let cols = 1; cols <= n; cols++) consider(gridPlan(sizes, cols, opts), `grid:${cols}`);
        break;
    }
    if (candidates.length === 0) throw new Error('stitch: no feasible layout (try a smaller gap)');
    candidates.sort((a, b) => a.score - b.score);
    const best = candidates[0];
    const out = await ctx.backend.render(best.plan, inputs);
    return { frames: [out], report: { layout: best.label, width: out.width, height: out.height } };
  },
});

/** Uniform cells, images fitted (contain) and centred. Cell size avoids upscaling the largest image. */
function gridPlan(
  sizes: Size[],
  cols: number,
  o: { gutter: number; margin: number; background: Rgba; maxSide: number; allowUpscale: boolean },
): CompositionPlan {
  const rows = Math.ceil(sizes.length / cols);
  const cellAspect = sizes.reduce((s, z) => s + z.width / z.height, 0) / sizes.length;
  let cellH = Math.max(...sizes.map((z) => Math.min(z.height, z.width / cellAspect)));
  let cellW = cellH * cellAspect;
  const total = (cw: number, ch: number) => ({
    w: cols * cw + (cols - 1) * o.gutter + 2 * o.margin,
    h: rows * ch + (rows - 1) * o.gutter + 2 * o.margin,
  });
  // Gutters and margins don't shrink with the cells, so scale only the cell area.
  const fixedW = (cols - 1) * o.gutter + 2 * o.margin;
  const fixedH = (rows - 1) * o.gutter + 2 * o.margin;
  const k = Math.min(1, (o.maxSide - fixedW) / (cols * cellW), (o.maxSide - fixedH) / (rows * cellH));
  cellW = Math.max(1, Math.floor(cellW * k));
  cellH = Math.max(1, Math.floor(cellH * k));
  const size = total(cellW, cellH);
  const blits = sizes.map((z, i) => {
    const s = Math.min(cellW / z.width, cellH / z.height, o.allowUpscale ? Infinity : 1);
    const w = Math.max(1, Math.round(z.width * s));
    const h = Math.max(1, Math.round(z.height * s));
    const cx = o.margin + (i % cols) * (cellW + o.gutter);
    const cy = o.margin + Math.floor(i / cols) * (cellH + o.gutter);
    return {
      input: i,
      src: { x: 0, y: 0, width: z.width, height: z.height },
      dst: { x: cx + Math.floor((cellW - w) / 2), y: cy + Math.floor((cellH - h) / 2), width: w, height: h },
    };
  });
  return { width: size.w, height: size.h, background: o.background, fills: [], blits };
}
