/**
 * Squarify: smart-slice one or more tall screenshots and repack the slices
 * side by side so the result is as close to the target aspect as possible.
 * Consecutive screenshots of the same width are treated as one continuous
 * strip (the seams are free cut points).
 */
import { analyzeCuts, chooseCuts, type CutChoice } from '../analysis/cutLines';
import { analyzeFrame } from '../analysis/frameAnalysis';
import { concatProfiles } from '../analysis/rowProfile';
import { contrastingDivider, parseColor } from '../core/color';
import { transposePlan } from '../core/plan';
import type { Frame, Rgba, TextLine } from '../core/types';
import { buildColumnsPlan, columnsSize, stripWidth, type StripPiece } from '../layout/columns';
import { defineTool } from './types';

export interface SquarifyParams extends Record<string, unknown> {
  targetAspect: number;
  columns: number;
  maxColumns: number;
  direction: 'auto' | 'vertical' | 'horizontal';
  gutter: number;
  margin: number;
  divider: boolean;
  background: string;
}

export const squarify = defineTool<SquarifyParams>({
  id: 'squarify',
  name: 'Make square',
  description:
    'Slices tall (or wide) images at safe spots, never through text, and lays the pieces side by side as close to square as possible.',
  category: 'smart',
  arity: 'all',
  params: [
    { key: 'targetAspect', label: 'Target aspect (width / height)', type: 'number', default: 1, min: 0.2, max: 5, step: 0.05 },
    { key: 'columns', label: 'Columns (0 = auto)', type: 'integer', default: 0, min: 0, max: 20 },
    { key: 'maxColumns', label: 'Max columns', type: 'integer', default: 8, min: 1, max: 20 },
    {
      key: 'direction',
      label: 'Direction',
      type: 'enum',
      default: 'auto',
      options: [
        { value: 'auto', label: 'Auto' },
        { value: 'vertical', label: 'Tall image (slice rows)' },
        { value: 'horizontal', label: 'Wide image (slice columns)' },
      ],
    },
    { key: 'gutter', label: 'Gap between columns (-1 = auto)', type: 'integer', default: -1, min: -1, max: 400, unit: 'px' },
    { key: 'margin', label: 'Outer margin', type: 'integer', default: 0, min: 0, max: 400, unit: 'px' },
    { key: 'divider', label: 'Draw divider line', type: 'boolean', default: true },
    { key: 'background', label: 'Background (auto = page colour)', type: 'color', default: 'auto' },
  ],
  async run(inputs, p, ctx) {
    if (inputs.length === 0) return { frames: [] };
    const tallness = inputs.reduce((s, f) => s + f.height, 0) / Math.max(...inputs.map((f) => f.width));
    const wideness = inputs.reduce((s, f) => s + f.width, 0) / Math.max(...inputs.map((f) => f.height));
    const transposed = p.direction === 'horizontal' || (p.direction === 'auto' && wideness > tallness && wideness > 1);
    const target = transposed ? 1 / p.targetAspect : p.targetAspect;

    const analyses = [];
    for (const f of inputs) analyses.push(await analyzeFrame(f, ctx, transposed));
    const pieces: StripPiece[] = [];
    let off = 0;
    const lines: TextLine[] = [];
    analyses.forEach((a, i) => {
      pieces.push({ input: i, width: a.width, height: a.height, offset: off });
      for (const l of a.textLines) lines.push({ ...l, box: { ...l.box, y: l.box.y + off } });
      off += a.height;
    });
    const W = stripWidth(pieces);
    const profile = concatProfiles(analyses.map((a) => a.profile));
    const analysis = analyzeCuts(profile, {
      boundaries: pieces.slice(1).map((pc) => pc.offset),
      textLines: lines,
      frameWidth: W,
    });

    const gutter = p.gutter >= 0 ? p.gutter : Math.max(6, Math.round(W * 0.02));
    const bg: Rgba = p.background === 'auto' ? profile.pageBackgrounds[0] : parseColor(p.background);
    const divider = p.divider ? contrastingDivider(bg) : null;

    let best: { k: number; choice: CutChoice; score: number } | null = null;
    const ks = p.columns > 0 ? [p.columns] : Array.from({ length: p.maxColumns }, (_, i) => i + 1);
    const scored: { columns: number; aspect: number; score: number }[] = [];
    for (const k of ks) {
      const choice = chooseCuts(analysis, k);
      if (!choice) continue;
      const size = columnsSize(W, choice.heights, { gutter, margin: p.margin });
      const aspect = size.width / size.height;
      // Squareness first; cut quality as a tie-breaker (forced cuts through text cost >= 100).
      const score = Math.abs(Math.log(aspect / target)) + 0.02 * choice.cost + 0.001 * k;
      scored.push({ columns: k, aspect: transposed ? 1 / aspect : aspect, score });
      if (!best || score < best.score) best = { k, choice, score };
    }
    if (!best) throw new Error('squarify: no valid layout');

    const cuts = best.choice.cuts;
    const report = {
      columns: best.k,
      transposed,
      cuts: cuts.map((c) => ({ y: c.y, kind: c.kind, cost: Number(c.cost.toFixed(3)), gap: c.gapSize })),
      textLines: lines.length,
      textAware: ctx.useText && !!ctx.backend.detectText,
      candidates: scored,
    };
    if (best.k === 1 && inputs.length === 1 && p.margin === 0) {
      return { frames: inputs, report: { ...report, unchanged: true } };
    }
    let plan = buildColumnsPlan(
      pieces,
      cuts.map((c) => c.y),
      { gutter, margin: p.margin, background: bg, divider },
    );
    if (transposed) plan = transposePlan(plan);
    const out: Frame = await ctx.backend.render(plan, inputs);
    out.meta.notes = cuts.filter((c) => c.kind !== 'gap' && c.kind !== 'boundary').map((c) => `Cut through ${c.kind === 'forced' ? 'text (no safe spot)' : 'non-text content'} at ${c.y}px`);
    return { frames: [out], report: { ...report, width: out.width, height: out.height } };
  },
});
