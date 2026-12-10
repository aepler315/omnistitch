/**
 * Safe cut-line detection and selection.
 *
 * A "cut" at y splits rows [.., y) from [y, ..). Candidates come from:
 *  1. gaps: runs of blank rows between content (best),
 *  2. boundaries: where two input images meet (free),
 *  3. fallback: the least busy rows elsewhere (through pictures), used only
 *     when no gap is near the ideal position.
 * Rows covered by recognised text are never candidates, whatever the source.
 */
import type { TextLine } from '../core/types';
import type { RowProfile } from './rowProfile';
import { runsOf } from './rowProfile';
import { textMask, type TextGuardOptions } from './textGuard';

export type CutKind = 'gap' | 'boundary' | 'fallback' | 'forced';

export interface CutCandidate {
  y: number;
  /** 0 = perfect gap, ~0.1 narrow gap, >=1 cutting through non-text content, >=100 forced through text. */
  cost: number;
  kind: CutKind;
  gapSize?: number;
}

export interface CutAnalysis {
  height: number;
  width: number;
  candidates: CutCandidate[];
  /** Rows protected by OCR text lines. */
  textRows: Uint8Array;
}

export interface CutAnalysisOptions extends TextGuardOptions {
  /** Minimum gap (rows) for a gap candidate. Default max(2, 0.004 * width). */
  minGap?: number;
  /** Gap size considered perfectly safe. Default max(6, 0.012 * width). */
  goodGap?: number;
  /** Rows where inputs meet, already in strip coordinates. */
  boundaries?: number[];
  /** OCR lines in strip coordinates. */
  textLines?: TextLine[];
}

export function analyzeCuts(profile: RowProfile, opts: CutAnalysisOptions = {}): CutAnalysis {
  const H = profile.height;
  const W = profile.width;
  const minGap = opts.minGap ?? Math.max(2, Math.round(0.004 * W));
  const goodGap = opts.goodGap ?? Math.max(6, Math.round(0.012 * W));
  const textRows = textMask(opts.textLines ?? [], H, opts);
  const candidates: CutCandidate[] = [];
  const taken = new Uint8Array(H + 1);

  for (const b of opts.boundaries ?? []) {
    if (b > 0 && b < H) {
      candidates.push({ y: b, cost: 0, kind: 'boundary' });
      taken[b] = 1;
    }
  }

  // Gap candidates: soft-blank rows that are not protected text.
  const usable = new Uint8Array(H);
  for (let y = 0; y < H; y++) usable[y] = profile.softBlank[y] && !textRows[y] ? 1 : 0;
  const gapRows = new Uint8Array(H);
  for (const run of runsOf(usable, minGap)) {
    const len = run.end - run.start;
    const centre = (run.start + run.end) / 2;
    let best = run.start;
    let bestScore = Infinity;
    for (let y = run.start + 1; y < run.end; y++) {
      // Cut between y-1 and y: both neighbouring rows should be clean.
      const ink = profile.inkCount[y - 1] + profile.inkCount[y];
      const score = ink * 1000 + Math.abs(y - centre);
      if (score < bestScore) {
        bestScore = score;
        best = y;
      }
    }
    if (len < 2) best = run.start;
    for (let y = run.start; y < run.end; y++) gapRows[y] = 1;
    const strict = profile.blank[best] && (best === 0 || profile.blank[best - 1]);
    const cost = 0.15 * (1 - Math.min(1, len / goodGap)) + (strict ? 0 : 0.1);
    if (best > 0 && best < H && !taken[best]) {
      candidates.push({ y: best, cost, kind: 'gap', gapSize: len });
      taken[best] = 1;
    }
    // Long empty stretches may need several cuts (e.g. max-height slicing): add evenly spaced extras.
    const spacing = Math.max(8, Math.round(0.02 * W));
    for (let y = run.start + spacing; y < run.end - spacing; y += spacing) {
      if (Math.abs(y - best) < spacing || taken[y] || y <= 0 || y >= H) continue;
      candidates.push({ y, cost: cost + 0.02, kind: 'gap', gapSize: len });
      taken[y] = 1;
    }
  }

  // Fallback candidates: the least busy non-text row in each window.
  const win = Math.max(8, Math.round(0.02 * W));
  for (let y0 = 1; y0 < H; y0 += win) {
    let best = -1;
    let bestCost = Infinity;
    let bestForced = -1;
    let bestForcedCost = Infinity;
    for (let y = y0; y < Math.min(H, y0 + win); y++) {
      if (gapRows[y] || taken[y]) continue;
      // Busyness of the two rows the cut separates.
      const c = 1 + 3 * Math.max(profile.ink[y - 1], profile.ink[y]);
      if (!textRows[y] && !textRows[y - 1]) {
        if (c < bestCost) {
          bestCost = c;
          best = y;
        }
      } else if (c < bestForcedCost) {
        bestForcedCost = c;
        bestForced = y;
      }
    }
    if (best > 0) candidates.push({ y: best, cost: bestCost, kind: 'fallback' });
    else if (bestForced > 0) candidates.push({ y: bestForced, cost: 100 + bestForcedCost, kind: 'forced' });
  }

  candidates.sort((a, b) => a.y - b.y);
  return { height: H, width: W, candidates, textRows };
}

export interface CutChoice {
  cuts: CutCandidate[];
  /** Segment heights, top to bottom. */
  heights: number[];
  cost: number;
}

export interface ChooseOptions {
  /** Hard maximum segment height. */
  maxSegment?: number;
  /** Weight of keeping segments equal height vs. cut quality. Default 4. */
  balanceWeight?: number;
}

/**
 * Pick exactly `segments - 1` cuts minimising
 *   sum(cut cost) + balanceWeight * sum(((h - H/segments) / (H/segments))^2)
 * by dynamic programming over the candidates.
 * Returns null when no valid choice exists (e.g. maxSegment too small).
 */
export function chooseCuts(analysis: CutAnalysis, segments: number, opts: ChooseOptions = {}): CutChoice | null {
  const H = analysis.height;
  if (segments <= 1) {
    if (opts.maxSegment !== undefined && H > opts.maxSegment) return null;
    return { cuts: [], heights: [H], cost: 0 };
  }
  const T = H / segments;
  const bw = opts.balanceWeight ?? 4;
  const maxH = Math.min(opts.maxSegment ?? Infinity, Math.ceil(T * 1.8));
  const minH = Math.floor(T * 0.3);
  const nodes: { y: number; cost: number; cand?: CutCandidate }[] = [
    { y: 0, cost: 0 },
    ...analysis.candidates.map((c) => ({ y: c.y, cost: c.cost, cand: c })),
    { y: H, cost: 0 },
  ];
  const n = nodes.length;
  const segPenalty = (h: number) => bw * ((h - T) / T) ** 2;
  let prev = new Float64Array(n).fill(Infinity);
  prev[0] = 0;
  const back: Int32Array[] = [];
  for (let j = 1; j <= segments; j++) {
    const cur = new Float64Array(n).fill(Infinity);
    const bk = new Int32Array(n).fill(-1);
    const lastLayer = j === segments;
    for (let i = 1; i < n; i++) {
      if (lastLayer && i !== n - 1) continue;
      if (!lastLayer && i === n - 1) continue;
      const yi = nodes[i].y;
      for (let p = i - 1; p >= 0; p--) {
        const h = yi - nodes[p].y;
        if (h > maxH) break;
        if (h < minH || prev[p] === Infinity) continue;
        const v = prev[p] + segPenalty(h) + nodes[i].cost;
        if (v < cur[i]) {
          cur[i] = v;
          bk[i] = p;
        }
      }
    }
    back.push(bk);
    prev = cur;
  }
  if (prev[n - 1] === Infinity) return null;
  const idx: number[] = [];
  let i = n - 1;
  for (let j = segments - 1; j >= 0; j--) {
    i = back[j][i];
    if (j > 0) idx.unshift(i);
  }
  const cuts = idx.map((k) => nodes[k].cand!);
  const ys = [0, ...cuts.map((c) => c.y), H];
  const heights = ys.slice(1).map((y, k) => y - ys[k]);
  return { cuts, heights, cost: prev[n - 1] };
}

/** Smallest number of segments that keeps every segment <= maxSegment, then best cuts for it. */
export function chooseCutsForMaxHeight(analysis: CutAnalysis, maxSegment: number, maxSegments = 64): CutChoice | null {
  const start = Math.max(1, Math.ceil(analysis.height / maxSegment));
  for (let k = start; k <= Math.max(start, maxSegments); k++) {
    const choice = chooseCuts(analysis, k, { maxSegment });
    if (choice) return choice;
  }
  return null;
}
