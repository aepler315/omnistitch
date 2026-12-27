/**
 * Row profile: for every pixel row, how much "content" it contains relative
 * to that row's own background colour. This is the pixel-level half of the
 * smart cut detection; OCR (textGuard.ts) is the other half.
 *
 * Works on any background colour (dark mode, coloured cards, vertical
 * gradients) because the background is estimated per row. Long vertical
 * lines (scrollbars, card borders, sidebars) are ignored so they do not hide
 * the gaps between paragraphs.
 */
import type { Rgba, RgbaImage } from '../core/types';

export interface RowProfileOptions {
  /** Max per-channel difference from the row background still counted as background. */
  tolerance?: number;
  /** Vertical ink runs at least this long (px) may be borders. Default max(120, 0.3 * width). Infinity disables. */
  longRun?: number;
  /** Only long runs at most this wide (px) count as borders; wider ones are solid content. Default max(6, 0.012 * width). */
  maxBorderWidth?: number;
}

export interface RowProfile {
  width: number;
  height: number;
  /** Count of content pixels per row (after ignoring long vertical lines). */
  inkCount: Uint32Array;
  /** inkCount / width. */
  ink: Float32Array;
  /** Background colour per row, packed as 0xRRGGBBAA. */
  bg: Uint32Array;
  /** Rows with (almost) no content. */
  blank: Uint8Array;
  /** Rows with very little content: still acceptable to cut through. */
  softBlank: Uint8Array;
  /** Rows of one plain colour. Stricter than `blank`: closer colours, and thin vertical lines count as content unless a pixel wide. */
  solid: Uint8Array;
  /** Pixels per column that differ from their row's background. Undefined when joined images differ in width. */
  columnInk?: Uint32Array;
  /** Most common background colours of blank rows, most frequent first. */
  pageBackgrounds: Rgba[];
}

/** Allows for JPEG/WebP noise, but not for faint content. */
const SOLID_TOLERANCE = 12;

export function pack([r, g, b, a]: Rgba): number {
  return ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
}

export function unpack(c: number): Rgba {
  return [(c >>> 24) & 255, (c >>> 16) & 255, (c >>> 8) & 255, c & 255];
}

export function computeRowProfile(img: RgbaImage, opts: RowProfileOptions = {}): RowProfile {
  const { width: W, height: H, data } = img;
  const tol = opts.tolerance ?? 28;
  const longRun = opts.longRun ?? Math.max(120, Math.round(0.3 * W));
  const flags = new Uint8Array(W * H);
  const bg = new Uint32Array(H);
  const solid = new Uint8Array(H);
  const columnInk = new Uint32Array(W);
  const strictMax = Math.max(1, Math.floor(0.002 * W));

  for (let y = 0; y < H; y++) {
    const row = y * W * 4;
    // Boyer-Moore majority vote on a quantised colour key.
    let cand = -1;
    let count = 0;
    for (let x = 0; x < W; x++) {
      const o = row + x * 4;
      const key = ((data[o] >> 4) << 12) | ((data[o + 1] >> 4) << 8) | ((data[o + 2] >> 4) << 4) | (data[o + 3] >> 4);
      if (count === 0) {
        cand = key;
        count = 1;
      } else if (key === cand) count++;
      else count--;
    }
    // Average the pixels in the winning bucket to get the background colour.
    let r = 0;
    let g = 0;
    let b = 0;
    let a = 0;
    let n = 0;
    for (let x = 0; x < W; x++) {
      const o = row + x * 4;
      const key = ((data[o] >> 4) << 12) | ((data[o + 1] >> 4) << 8) | ((data[o + 2] >> 4) << 4) | (data[o + 3] >> 4);
      if (key === cand) {
        r += data[o];
        g += data[o + 1];
        b += data[o + 2];
        a += data[o + 3];
        n++;
      }
    }
    if (n === 0) n = 1;
    r = Math.round(r / n);
    g = Math.round(g / n);
    b = Math.round(b / n);
    a = Math.round(a / n);
    bg[y] = pack([r, g, b, a]);
    const fo = y * W;
    let marks = 0;
    for (let x = 0; x < W; x++) {
      const o = row + x * 4;
      const d = Math.max(
        Math.abs(data[o] - r),
        Math.abs(data[o + 1] - g),
        Math.abs(data[o + 2] - b),
        Math.abs(data[o + 3] - a),
      );
      if (d > tol) flags[fo + x] = 1;
      if (d > SOLID_TOLERANCE) {
        marks++;
        columnInk[x]++;
      }
    }
    solid[y] = marks <= strictMax ? 1 : 0;
  }

  // Remove thin long vertical runs (borders, scrollbars). Mark long runs first, then
  // clear only horizontally narrow stretches of them so broad solid content survives.
  if (Number.isFinite(longRun)) {
    const maxBorder = opts.maxBorderWidth ?? Math.max(6, Math.round(0.012 * W));
    const long = new Uint8Array(W * H);
    let any = false;
    for (let x = 0; x < W; x++) {
      let start = -1;
      for (let y = 0; y <= H; y++) {
        const on = y < H && flags[y * W + x] === 1;
        if (on && start < 0) start = y;
        if (!on && start >= 0) {
          if (y - start >= longRun) {
            for (let k = start; k < y; k++) long[k * W + x] = 1;
            any = true;
          }
          start = -1;
        }
      }
    }
    if (any) {
      for (let y = 0; y < H; y++) {
        const fo = y * W;
        let start = -1;
        for (let x = 0; x <= W; x++) {
          const on = x < W && long[fo + x] === 1;
          if (on && start < 0) start = x;
          if (!on && start >= 0) {
            if (x - start <= maxBorder) for (let k = start; k < x; k++) flags[fo + k] = 0;
            start = -1;
          }
        }
      }
    }
  }

  const inkCount = new Uint32Array(H);
  const ink = new Float32Array(H);
  const blank = new Uint8Array(H);
  const softBlank = new Uint8Array(H);
  const softMax = Math.max(2, Math.floor(0.012 * W));
  for (let y = 0; y < H; y++) {
    let c = 0;
    const fo = y * W;
    for (let x = 0; x < W; x++) c += flags[fo + x];
    inkCount[y] = c;
    ink[y] = c / W;
    blank[y] = c <= strictMax ? 1 : 0;
    softBlank[y] = c <= softMax ? 1 : 0;
  }

  const hist = new Map<number, number>();
  let blankRows = 0;
  for (let y = 0; y < H; y++) {
    if (!blank[y]) continue;
    blankRows++;
    hist.set(bg[y], (hist.get(bg[y]) ?? 0) + 1);
  }
  const pageBackgrounds = [...hist.entries()]
    .filter(([, n]) => n >= Math.max(1, blankRows * 0.05))
    .sort((p, q) => q[1] - p[1])
    .map(([c]) => unpack(c));
  if (pageBackgrounds.length === 0) pageBackgrounds.push(unpack(bg[Math.floor(H / 2)] ?? 0xffffffff));

  return { width: W, height: H, inkCount, ink, bg, blank, softBlank, solid, columnInk, pageBackgrounds };
}

/** Concatenate profiles of images stacked vertically (same width assumed for scale). */
export function concatProfiles(profiles: RowProfile[]): RowProfile {
  const H = profiles.reduce((s, p) => s + p.height, 0);
  const out: RowProfile = {
    width: Math.max(...profiles.map((p) => p.width)),
    height: H,
    inkCount: new Uint32Array(H),
    ink: new Float32Array(H),
    bg: new Uint32Array(H),
    blank: new Uint8Array(H),
    softBlank: new Uint8Array(H),
    solid: new Uint8Array(H),
    pageBackgrounds: [],
  };
  if (profiles.every((p) => p.columnInk && p.width === out.width)) {
    out.columnInk = new Uint32Array(out.width);
    for (const p of profiles) p.columnInk!.forEach((n, x) => (out.columnInk![x] += n));
  }
  let off = 0;
  const seen = new Set<number>();
  for (const p of profiles) {
    out.inkCount.set(p.inkCount, off);
    out.ink.set(p.ink, off);
    out.bg.set(p.bg, off);
    out.blank.set(p.blank, off);
    out.softBlank.set(p.softBlank, off);
    out.solid.set(p.solid, off);
    off += p.height;
    for (const c of p.pageBackgrounds) {
      const k = pack(c);
      if (!seen.has(k)) {
        seen.add(k);
        out.pageBackgrounds.push(c);
      }
    }
  }
  return out;
}

export interface Run {
  start: number;
  /** Exclusive. */
  end: number;
}

/** Maximal runs of rows where `mask` is set. */
export function runsOf(mask: Uint8Array, minLength = 1): Run[] {
  const runs: Run[] = [];
  let start = -1;
  for (let y = 0; y <= mask.length; y++) {
    const on = y < mask.length && mask[y] === 1;
    if (on && start < 0) start = y;
    if (!on && start >= 0) {
      if (y - start >= minLength) runs.push({ start, end: y });
      start = -1;
    }
  }
  return runs;
}
