import { analyzeCuts, chooseCuts, chooseCutsForMaxHeight } from '../analysis/cutLines';
import { analyzeFrame } from '../analysis/frameAnalysis';
import { transposeRect } from '../core/plan';
import type { Frame, Rect } from '../core/types';
import { defineTool } from './types';

export interface SliceParams extends Record<string, unknown> {
  mode: 'count' | 'maxHeight' | 'maxAspect';
  count: number;
  maxHeight: number;
  maxAspect: number;
  direction: 'vertical' | 'horizontal';
}

let groupCounter = 0;

/** Split one image into several at safe cut lines (never through text). */
export const slice = defineTool<SliceParams>({
  id: 'slice',
  name: 'Slice',
  description: 'Splits a long image into separate images at safe spots between content, never through a line of text.',
  category: 'smart',
  arity: 'each',
  params: [
    {
      key: 'mode',
      label: 'Split by',
      type: 'enum',
      default: 'maxAspect',
      options: [
        { value: 'count', label: 'Number of pieces' },
        { value: 'maxHeight', label: 'Max piece height' },
        { value: 'maxAspect', label: 'Max piece height / width' },
      ],
    },
    { key: 'count', label: 'Pieces', type: 'integer', default: 2, min: 1, max: 64 },
    { key: 'maxHeight', label: 'Max height', type: 'integer', default: 2048, min: 64, max: 100000, unit: 'px' },
    { key: 'maxAspect', label: 'Max height / width', type: 'number', default: 2, min: 0.25, max: 20, step: 0.25 },
    {
      key: 'direction',
      label: 'Direction',
      type: 'enum',
      default: 'vertical',
      options: [
        { value: 'vertical', label: 'Top to bottom' },
        { value: 'horizontal', label: 'Left to right' },
      ],
    },
  ],
  async run([frame], p, ctx) {
    const transposed = p.direction === 'horizontal';
    const a = await analyzeFrame(frame, ctx, transposed);
    const analysis = analyzeCuts(a.profile, { textLines: a.textLines, frameWidth: a.width });
    const maxH = p.mode === 'maxHeight' ? p.maxHeight : p.mode === 'maxAspect' ? Math.round(p.maxAspect * a.width) : 0;
    const choice = p.mode === 'count' ? chooseCuts(analysis, p.count) : chooseCutsForMaxHeight(analysis, maxH);
    if (!choice) throw new Error('slice: could not find a valid set of cuts');
    if (choice.cuts.length === 0) return { frames: [frame], report: { cuts: [] } };
    const ys = [0, ...choice.cuts.map((c) => c.y), a.height];
    const group = `slice-${++groupCounter}`;
    const frames: Frame[] = [];
    for (let i = 0; i < ys.length - 1; i++) {
      let r: Rect = { x: 0, y: ys[i], width: a.width, height: ys[i + 1] - ys[i] };
      if (transposed) r = transposeRect(r);
      const out = await ctx.backend.render(
        {
          width: r.width,
          height: r.height,
          background: [0, 0, 0, 0],
          fills: [],
          blits: [{ input: 0, src: r, dst: { x: 0, y: 0, width: r.width, height: r.height } }],
        },
        [frame],
      );
      out.meta.group = group;
      out.meta.groupIndex = i;
      frames.push(out);
    }
    return {
      frames,
      report: { cuts: choice.cuts.map((c) => ({ y: c.y, kind: c.kind, cost: Number(c.cost.toFixed(3)) })), heights: choice.heights },
    };
  },
});
