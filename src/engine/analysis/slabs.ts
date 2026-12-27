/**
 * Solid slabs: stretches of rows (or columns) that are one plain colour from
 * edge to edge. They carry no information, so layouts can hide part of them
 * to get closer to a target shape. At least a small gap always stays, so
 * neighbouring content never touches.
 */
import type { TextLine } from '../core/types';
import { runsOf, unpack, type RowProfile, type Run } from './rowProfile';

/** Rows of one slab may differ this much per channel; more means a gradient or a photo. */
const SAME_COLOUR = 4;

/** Slabs of rows at least `minLength` long, skipping rows in `protectedRows`. */
export function rowSlabs(profile: RowProfile, protectedRows: Uint8Array, minLength: number): Run[] {
  const out: Run[] = [];
  let start = -1;
  let first = [0, 0, 0, 0];
  const close = (end: number) => {
    if (start >= 0 && end - start >= minLength) out.push({ start, end });
    start = -1;
  };
  for (let y = 0; y < profile.height; y++) {
    if (!profile.solid[y] || protectedRows[y]) {
      close(y);
      continue;
    }
    const c = unpack(profile.bg[y]);
    if (start >= 0 && c.some((v, i) => Math.abs(v - first[i]) > SAME_COLOUR)) close(y);
    if (start < 0) {
      start = y;
      first = c;
    }
  }
  close(profile.height);
  return out;
}

/** Slabs of columns in full-resolution pixels: every pixel is its own row's background. */
export function columnSlabs(profile: RowProfile, width: number, lines: TextLine[], minLength: number): Run[] {
  if (!profile.columnInk) return [];
  const scale = width / profile.width;
  const free = Uint8Array.from(profile.columnInk, (n) => (n === 0 ? 1 : 0));
  for (const { box } of lines) {
    for (let x = Math.max(0, Math.floor(box.x / scale)); x < Math.min(free.length, Math.ceil((box.x + box.width) / scale)); x++) free[x] = 0;
  }
  return runsOf(free)
    .map((r) => ({ start: Math.ceil(r.start * scale), end: Math.floor(r.end * scale) }))
    .filter((r) => r.end - r.start >= minLength);
}

/**
 * Ranges to hide so that at least `amount` rows go, if the slabs allow it.
 * The biggest slabs shrink first, all to the same size, and never below `minGap`.
 */
export function hideFromSlabs(slabs: Run[], amount: number, minGap: number): Run[] {
  if (amount <= 0) return [];
  const freed = (cap: number) => slabs.reduce((s, r) => s + Math.max(0, r.end - r.start - cap), 0);
  let lo = minGap;
  let hi = Math.max(minGap, ...slabs.map((r) => r.end - r.start));
  // Largest gap size that still frees enough.
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (freed(mid) >= amount) lo = mid;
    else hi = mid - 1;
  }
  return slabs
    .filter((r) => r.end - r.start > lo)
    .map((r) => {
      const start = r.start + Math.floor(lo / 2);
      return { start, end: start + (r.end - r.start - lo) };
    });
}

/** What is left of [0, length) after hiding `hidden` (sorted, not overlapping). */
export function keptRuns(length: number, hidden: Run[]): Run[] {
  const out: Run[] = [];
  let y = 0;
  for (const h of hidden) {
    if (h.start > y) out.push({ start: y, end: h.start });
    y = h.end;
  }
  if (y < length) out.push({ start: y, end: length });
  return out;
}

/** Parts of `runs` inside [start, end). */
export function clipRuns(runs: Run[], start: number, end: number): Run[] {
  return runs.map((r) => ({ start: Math.max(r.start, start), end: Math.min(r.end, end) })).filter((r) => r.end > r.start);
}

/** Median length of the runs up to `max` long: on a page of text, the space between lines. 0 when there are none. */
export function typicalGap(runs: Run[], max: number): number {
  const sizes = runs.map((r) => r.end - r.start).filter((n) => n <= max).sort((a, b) => a - b);
  return sizes[Math.floor(sizes.length / 2)] ?? 0;
}

export const runTotal = (runs: Run[]) => runs.reduce((s, r) => s + r.end - r.start, 0);

/** Position in the shortened strip of row `y` of the full strip. */
export function toShort(y: number, hidden: Run[]): number {
  let gone = 0;
  for (const h of hidden) {
    if (h.start >= y) break;
    gone += Math.min(y, h.end) - h.start;
  }
  return y - gone;
}

/** Row of the full strip shown at `y` in the shortened strip. */
export function toFull(y: number, hidden: Run[]): number {
  let full = y;
  for (const h of hidden) {
    if (h.start > full) break;
    full += h.end - h.start;
  }
  return full;
}

export function shortenProfile(p: RowProfile, hidden: Run[]): RowProfile {
  const kept = keptRuns(p.height, hidden);
  const height = runTotal(kept);
  const pick = <T extends Uint8Array | Uint32Array | Float32Array>(src: T, out: T): T => {
    let y = 0;
    for (const r of kept) {
      out.set(src.subarray(r.start, r.end), y);
      y += r.end - r.start;
    }
    return out;
  };
  return {
    ...p,
    height,
    inkCount: pick(p.inkCount, new Uint32Array(height)),
    ink: pick(p.ink, new Float32Array(height)),
    bg: pick(p.bg, new Uint32Array(height)),
    blank: pick(p.blank, new Uint8Array(height)),
    softBlank: pick(p.softBlank, new Uint8Array(height)),
    solid: pick(p.solid, new Uint8Array(height)),
  };
}
