/**
 * Justified layouts for stitching photos: images keep their order and aspect
 * ratio, every image in a row gets the same height, every row the same width.
 * The number of rows is chosen so the whole canvas is as close as possible
 * to the target aspect. "Columns" is the same problem transposed.
 */
import type { Blit, CompositionPlan, Rgba } from '../core/types';

export interface Size {
  width: number;
  height: number;
}

/** Split `aspects` (in order) into `rows` groups with sums as equal as possible (linear partition DP). */
export function linearPartition(weights: number[], rows: number): number[][] {
  const n = weights.length;
  rows = Math.min(rows, n);
  const prefix = [0];
  for (const w of weights) prefix.push(prefix[prefix.length - 1] + w);
  const target = prefix[n] / rows;
  // dp[r][i]: best cost covering first i items with r rows; cost = sum of squared deviation.
  const dp: number[][] = Array.from({ length: rows + 1 }, () => new Array(n + 1).fill(Infinity));
  const bk: number[][] = Array.from({ length: rows + 1 }, () => new Array(n + 1).fill(-1));
  dp[0][0] = 0;
  for (let r = 1; r <= rows; r++) {
    for (let i = r; i <= n; i++) {
      for (let j = r - 1; j < i; j++) {
        const s = prefix[i] - prefix[j];
        const v = dp[r - 1][j] + (s - target) ** 2;
        if (v < dp[r][i]) {
          dp[r][i] = v;
          bk[r][i] = j;
        }
      }
    }
  }
  const groups: number[][] = [];
  let i = n;
  for (let r = rows; r >= 1; r--) {
    const j = bk[r][i];
    groups.unshift(Array.from({ length: i - j }, (_, k) => j + k));
    i = j;
  }
  return groups;
}

export interface JustifiedResult {
  plan: CompositionPlan;
  rows: number[][];
  aspect: number;
  /** False when some image would get less than 1px (gutters wider than the row allows). */
  feasible: boolean;
}

/**
 * Lay out `sizes` in justified rows. Width is the largest that avoids
 * upscaling any image (unless allowUpscale), capped by maxSide.
 */
export function justifiedRows(
  sizes: Size[],
  rows: number[][],
  o: { gutter: number; margin: number; background: Rgba; maxSide: number; allowUpscale: boolean },
): JustifiedResult {
  const g = o.gutter;
  const rowAspect = rows.map((r) => r.reduce((s, i) => s + sizes[i].width / sizes[i].height, 0));
  // Content width Wc: row height h_r = (Wc - g*(n_r-1)) / S_r.
  let Wc = Infinity;
  if (!o.allowUpscale) {
    rows.forEach((r, ri) => {
      for (const i of r) Wc = Math.min(Wc, sizes[i].height * rowAspect[ri] + g * (r.length - 1));
    });
  } else {
    Wc = Math.max(...rows.map((r) => r.reduce((s, i) => s + sizes[i].width, 0) + g * (r.length - 1)));
  }
  const heightFor = (w: number) => rows.reduce((s, r, ri) => s + (w - g * (r.length - 1)) / rowAspect[ri], 0) + g * (rows.length - 1);
  // Cap the longest side (height grows monotonically with width).
  const cap = o.maxSide - 2 * o.margin;
  if (Math.max(Wc, heightFor(Wc)) > cap) {
    let lo = 1;
    let hi = Math.min(Wc, cap);
    for (let it = 0; it < 40; it++) {
      const mid = (lo + hi) / 2;
      if (Math.max(mid, heightFor(mid)) > cap) hi = mid;
      else lo = mid;
    }
    Wc = lo;
  }
  Wc = Math.max(1, Math.floor(Wc));
  const blits: Blit[] = [];
  let y = o.margin;
  rows.forEach((r, ri) => {
    const h = Math.max(1, Math.round((Wc - g * (r.length - 1)) / rowAspect[ri]));
    const avail = Wc - g * (r.length - 1);
    let acc = 0;
    let x = o.margin;
    r.forEach((i, k) => {
      acc += sizes[i].width / sizes[i].height;
      // Cumulative rounding so the row fills the width exactly.
      const xEnd = o.margin + g * k + Math.round((acc / rowAspect[ri]) * avail);
      blits.push({ input: i, src: { x: 0, y: 0, width: sizes[i].width, height: sizes[i].height }, dst: { x, y, width: xEnd - x, height: h } });
      x = xEnd + g;
    });
    y += h + (ri < rows.length - 1 ? g : 0);
  });
  const width = Wc + 2 * o.margin;
  const height = y + o.margin;
  const feasible = blits.every((b) => b.dst.width >= 1 && b.dst.height >= 1);
  return { plan: { width, height, background: o.background, fills: [], blits }, rows, aspect: width / height, feasible };
}
