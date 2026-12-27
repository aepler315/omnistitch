/**
 * Newspaper-style column layout for slices of a vertical strip: segment 1
 * is the left column, segment 2 the next, and so on, all at original scale.
 */
import type { Blit, CompositionPlan, Fill, Rgba } from '../core/types';

/** One input image placed in the strip, top to bottom. */
export interface StripPiece {
  input: number;
  width: number;
  height: number;
  /** y of the piece's first row in strip coordinates. */
  offset: number;
  /** Top-left corner to read from in the input. Default 0, 0. */
  srcX?: number;
  srcY?: number;
  /** Left edge in the column. Default: centred. */
  x?: number;
}

export interface ColumnsLayoutOptions {
  gutter: number;
  margin: number;
  background: Rgba;
  divider: Rgba | null;
}

export function stripWidth(pieces: StripPiece[]): number {
  return Math.max(...pieces.map((p) => (p.x ?? 0) + p.width));
}

export function columnsSize(stripW: number, heights: number[], o: Pick<ColumnsLayoutOptions, 'gutter' | 'margin'>) {
  const k = heights.length;
  return {
    width: k * stripW + (k - 1) * o.gutter + 2 * o.margin,
    height: Math.max(...heights) + 2 * o.margin,
  };
}

/** Build the plan given the cut rows (strip coordinates, sorted, exclusive of 0 and H). */
export function buildColumnsPlan(pieces: StripPiece[], cuts: number[], o: ColumnsLayoutOptions): CompositionPlan {
  const H = pieces.reduce((s, p) => Math.max(s, p.offset + p.height), 0);
  const W = stripWidth(pieces);
  const ys = [0, ...cuts, H];
  const heights = ys.slice(1).map((y, i) => y - ys[i]);
  const size = columnsSize(W, heights, o);
  const blits: Blit[] = [];
  const fills: Fill[] = [];
  for (let i = 0; i < heights.length; i++) {
    const a = ys[i];
    const b = ys[i + 1];
    const colX = o.margin + i * (W + o.gutter);
    for (const p of pieces) {
      const s = Math.max(a, p.offset);
      const e = Math.min(b, p.offset + p.height);
      if (e <= s) continue;
      const x = colX + (p.x ?? Math.floor((W - p.width) / 2));
      blits.push({
        input: p.input,
        src: { x: p.srcX ?? 0, y: (p.srcY ?? 0) + s - p.offset, width: p.width, height: e - s },
        dst: { x, y: o.margin + (s - a), width: p.width, height: e - s },
      });
    }
    if (o.divider && i < heights.length - 1 && o.gutter > 0) {
      // A thin line centred in the gutter tells readers (and models) that columns are separate.
      const lineW = Math.max(1, Math.round(o.gutter / 4));
      fills.push({
        rect: { x: colX + W + Math.floor((o.gutter - lineW) / 2), y: 0, width: lineW, height: size.height },
        color: o.divider,
      });
    }
  }
  return { width: size.width, height: size.height, background: o.background, fills, blits };
}
