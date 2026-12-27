/**
 * Squarify: smart-slice one or more tall screenshots and repack the slices
 * side by side so the result is as close to the target aspect as possible.
 * Consecutive screenshots of the same width are treated as one continuous
 * strip (the seams are free cut points).
 *
 * Solid slabs (rows or columns of one plain colour) are hidden as far as
 * needed to reach the target: rows when the layout is too tall, columns when
 * it is too wide.
 */
import { analyzeCuts, chooseCuts, type CutChoice } from '../analysis/cutLines';
import { analyzeFrame } from '../analysis/frameAnalysis';
import { concatProfiles, type Run } from '../analysis/rowProfile';
import { clipRuns, columnSlabs, hideFromSlabs, keptRuns, rowSlabs, runTotal, shortenProfile, toFull, toShort, typicalGap } from '../analysis/slabs';
import { textMask } from '../analysis/textGuard';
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
  hideSolid: boolean;
}

export const squarify = defineTool<SquarifyParams>({
  id: 'squarify',
  name: 'Make square',
  description:
    'Slices tall (or wide) images at safe spots, never through text, and lays the pieces side by side as close to square as possible.',
  category: 'smart',
  arity: 'all',
  params: [
    {
      key: 'hideSolid',
      label: 'Hide solid areas',
      type: 'boolean',
      default: true,
      description: 'Removes as many plain rows or columns as it takes to get square.',
    },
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
    const gutter = p.gutter >= 0 ? p.gutter : Math.max(6, Math.round(W * 0.02));
    const bg: Rgba = p.background === 'auto' ? profile.pageBackgrounds[0] : parseColor(p.background);
    const divider = p.divider ? contrastingDivider(bg) : null;

    const H = profile.height;
    const minGap = Math.max(4, Math.round(W * 0.008));
    const gaps = p.hideSolid ? rowSlabs(profile, textMask(lines, H), 2) : [];
    // Gaps stay clearly bigger than the space between lines of text, so paragraphs still stand out.
    const rowGap = Math.max(minGap, Math.min(Math.round(W * 0.02), Math.round(1.5 * typicalGap(gaps, W * 0.03))));
    const rows = gaps.filter((g) => g.end - g.start > rowGap);
    // Columns can only go when every input lines up.
    const cols = p.hideSolid && pieces.every((pc) => pc.width === W) ? columnSlabs(profile, W, lines, minGap + 1) : [];

    const shorten = (hidden: Run[]) =>
      analyzeCuts(hidden.length ? shortenProfile(profile, hidden) : profile, {
        boundaries: pieces.slice(1).map((pc) => toShort(pc.offset, hidden)),
        textLines: hidden.length ? lines.map((l) => ({ ...l, box: { ...l.box, y: toShort(l.box.y, hidden) } })) : lines,
      });
    const full = shorten([]);

    interface Layout {
      k: number;
      choice: CutChoice;
      hiddenRows: Run[];
      hiddenCols: Run[];
      aspect: number;
      score: number;
    }
    const layoutFor = (k: number): Layout | null => {
      let choice = chooseCuts(full, k);
      if (!choice) return null;
      const sizeOf = (c: CutChoice, w: number) => columnsSize(w, c.heights, { gutter, margin: p.margin });
      // Too tall: hide rows. Columns rarely end up equally tall, so repeat with what is still missing.
      let hiddenRows: Run[] = [];
      const idealHeight = sizeOf(choice, W).width / target;
      for (let pass = 0; pass < 3 && rows.length; pass++) {
        const excess = Math.ceil(sizeOf(choice, W).height - idealHeight) * k;
        if (excess <= 0) break;
        const more = hideFromSlabs(rows, runTotal(hiddenRows) + excess, rowGap);
        if (runTotal(more) <= runTotal(hiddenRows)) break;
        const next = chooseCuts(shorten(more), k);
        if (!next || Math.max(...next.heights) >= Math.max(...choice.heights)) break;
        choice = next;
        hiddenRows = more;
      }
      if (hiddenRows.length) {
        // The tallest column sets the height; the others only need to match it.
        const cuts = choice.cuts.map((c) => toFull(c.y, hiddenRows));
        const height = Math.max(...choice.heights);
        hiddenRows = [0, ...cuts].flatMap((start, i) => {
          const end = cuts[i] ?? H;
          return hideFromSlabs(clipRuns(rows, start, end), end - start - height, rowGap);
        });
        choice = { ...choice, cuts: choice.cuts.map((c, i) => ({ ...c, y: toShort(cuts[i], hiddenRows) })) };
        choice.heights = [...choice.cuts.map((c) => c.y), H - runTotal(hiddenRows)].map((y, i) => y - (choice!.cuts[i - 1]?.y ?? 0));
      }
      // Too wide: hide columns.
      const size = sizeOf(choice, W);
      const hiddenCols = hideFromSlabs(cols, Math.floor((size.width - size.height * target) / k), minGap);
      const final = sizeOf(choice, W - runTotal(hiddenCols));
      const aspect = final.width / final.height;
      // Squareness first; cut quality and hiding little as tie-breakers (forced cuts through text cost >= 100).
      const hiddenShare = runTotal(hiddenRows) / H + runTotal(hiddenCols) / W;
      const score = Math.abs(Math.log(aspect / target)) + 0.02 * choice.cost + 0.001 * k + 0.05 * hiddenShare;
      return { k, choice, hiddenRows, hiddenCols, aspect, score };
    };

    let best: Layout | null = null;
    const ks = p.columns > 0 ? [p.columns] : Array.from({ length: p.maxColumns }, (_, i) => i + 1);
    const scored: { columns: number; aspect: number; score: number }[] = [];
    for (const k of ks) {
      const l = layoutFor(k);
      if (!l) continue;
      scored.push({ columns: k, aspect: transposed ? 1 / l.aspect : l.aspect, score: l.score });
      if (!best || l.score < best.score) best = l;
    }
    if (!best) throw new Error('squarify: no valid layout');

    const { hiddenRows, hiddenCols } = best;
    // Report cuts in the original strip's coordinates.
    const cuts = best.choice.cuts.map((c) => ({ ...c, y: toFull(c.y, hiddenRows) }));
    const [goneRows, goneCols] = [runTotal(hiddenRows), runTotal(hiddenCols)];
    const report = {
      columns: best.k,
      transposed,
      cuts: cuts.map((c) => ({ y: c.y, kind: c.kind, cost: Number(c.cost.toFixed(3)), gap: c.gapSize })),
      hidden: transposed ? { rows: goneCols, columns: goneRows } : { rows: goneRows, columns: goneCols },
      textLines: lines.length,
      textAware: ctx.useText && !!ctx.backend.detectText,
      candidates: scored,
    };
    if (best.k === 1 && inputs.length === 1 && p.margin === 0 && !goneRows && !goneCols) {
      return { frames: inputs, report: { ...report, unchanged: true } };
    }
    let plan = buildColumnsPlan(
      goneRows || goneCols ? keptPieces(pieces, H, W, hiddenRows, hiddenCols) : pieces,
      best.choice.cuts.map((c) => c.y),
      { gutter, margin: p.margin, background: bg, divider },
    );
    if (transposed) plan = transposePlan(plan);
    const out: Frame = await ctx.backend.render(plan, inputs);
    out.meta.notes = cuts.filter((c) => c.kind !== 'gap' && c.kind !== 'boundary').map((c) => `Cut through ${c.kind === 'forced' ? 'text (no safe spot)' : 'non-text content'} at ${c.y}px`);
    return { frames: [out], report: { ...report, width: out.width, height: out.height } };
  },
});

/** Split the inputs into the parts that stay visible, placed in the shortened strip. */
function keptPieces(pieces: StripPiece[], H: number, W: number, hiddenRows: Run[], hiddenCols: Run[]): StripPiece[] {
  const out: StripPiece[] = [];
  const colRuns = hiddenCols.length ? keptRuns(W, hiddenCols) : null;
  for (const run of keptRuns(H, hiddenRows)) {
    for (const pc of pieces) {
      const start = Math.max(run.start, pc.offset);
      const end = Math.min(run.end, pc.offset + pc.height);
      if (end <= start) continue;
      const base = { input: pc.input, height: end - start, offset: toShort(start, hiddenRows), srcY: start - pc.offset };
      if (!colRuns) out.push({ ...base, width: pc.width });
      else for (const c of colRuns) out.push({ ...base, width: c.end - c.start, srcX: c.start, x: toShort(c.start, hiddenCols) });
    }
  }
  return out;
}
