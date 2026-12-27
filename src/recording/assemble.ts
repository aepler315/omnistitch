/** Turns the frames of a recording, each placed on the page, into one text. */
import { median, samePlace, type Line } from './match';

export interface PlacedFrame {
  /** pageY = screenY + offset */
  offset: number;
  width: number;
  height: number;
  lines: Line[];
}

/** A stretch of the recording whose frames could be followed without a break. */
export interface Section {
  startMs: number;
  endMs: number;
  frames: PlacedFrame[];
}

export interface RecordingText {
  /** Wrapped lines joined into paragraphs, with a blank line between them. */
  text: string;
  /** One line per line on the screen. */
  lines: string;
  /** Places where the scrolling couldn't be followed, marked "[…]" in the text. */
  gaps: number;
  /** A brief other screen at the start or end was left out. */
  trimmed: boolean;
}

export const GAP = '[…]';

export function assemble({ sections, trimmed }: { sections: Section[]; trimmed: boolean }): RecordingText {
  // Bars found while one part scrolled are also there in a part that didn't.
  const bars = sections.flatMap((s) => findBars(s.frames));
  // Two parts that couldn't be matched show different text, so what they share in the same place is a bar.
  sections.slice(1).forEach((s, i) => {
    const before = sections[i].frames.at(-1)!.lines;
    bars.push(...s.frames[0].lines.filter((l) => before.some((m) => samePlace(l, m))));
  });
  const pages = sections.map((s, i) => mergeLines(s.frames, bars, { before: i > 0, after: i < sections.length - 1 })).filter((p) => p.length);
  const join = (parts: string[]) => parts.join(`\n\n${GAP}\n\n`);
  return {
    text: join(pages.map((p) => paragraphs(p).join('\n\n'))),
    lines: join(pages.map((p) => rows(p).map((r) => r.text).join('\n'))),
    gaps: Math.max(0, pages.length - 1),
    trimmed,
  };
}

/** Lines that stay put while the page scrolls: status bar, title, tab bar. */
function findBars(frames: PlacedFrame[]): Line[] {
  // Comparing against a spread of frames is enough, and keeps long recordings quick.
  const every = Math.max(1, Math.ceil(frames.length / 16));
  const sample = frames.filter((_, i) => i % every === 0 || i === frames.length - 1);
  const offsets: number[] = [];
  for (const f of sample) if (!offsets.some((o) => Math.abs(o - f.offset) < 0.03 * f.height)) offsets.push(f.offset);
  const needed = offsets.length > 2 ? 2 : 1;
  const bars: Line[] = [];
  for (const f of sample) {
    for (const l of f.lines) {
      if (bars.some((b) => samePlace(l, b))) continue;
      let still = 0;
      let moved = 0;
      let missing = 0;
      for (const g of sample) {
        const shift = f.offset - g.offset;
        if (Math.abs(shift) < 1.5 * l.height) continue;
        if (g.lines.some((m) => samePlace(l, m))) still++;
        // Page text shows up where it scrolled to; a bar doesn't.
        const y = l.y + shift;
        if (y < 0.2 * g.height || y > 0.8 * g.height) continue;
        if (g.lines.some((m) => samePlace({ ...l, y }, m))) moved++;
        else missing++;
      }
      if (still >= needed && missing > moved) bars.push(l);
    }
  }
  return bars;
}

function withoutBars(f: PlacedFrame, bars: Line[]): PlacedFrame & { top: number; bottom: number } {
  const own = f.lines.filter((l) => bars.some((b) => samePlace(l, b)));
  // A bar covers everything beyond it, so changing parts such as the clock go too.
  const top = Math.max(0, ...own.filter((l) => l.y < 0.3 * f.height).map((l) => l.y + l.height));
  const bottom = Math.min(f.height, ...own.filter((l) => l.y > 0.7 * f.height).map((l) => l.y));
  const lines = f.lines.filter((l) => !own.includes(l) && l.y + l.height / 2 > top && l.y + l.height / 2 < bottom);
  return { ...f, lines, top, bottom };
}

/** One entry per line of the page, using the reading most frames agree on. */
export function mergeLines(input: PlacedFrame[], bars: Line[], gap = { before: false, after: false }): Line[] {
  const frames = input.map((f) => withoutBars(f, bars));
  interface Seen {
    box: Line;
    readings: { line: Line; weight: number; cut: boolean }[];
  }
  const all: Seen[] = [];
  for (const f of frames) {
    for (const l of f.lines) {
      const line = { ...l, y: l.y + f.offset };
      // Lines near the edge of the visible part may be cut in half.
      const cut = l.y - f.top < 1.5 * l.height || f.bottom - (l.y + l.height) < 1.5 * l.height;
      const weight = Math.max(0.1, l.confidence) * (cut ? 0.1 : 1);
      const match = all.find(({ box: b }) => {
        const overlap = Math.min(b.x + b.width, line.x + line.width) - Math.max(b.x, line.x);
        return Math.abs(b.y + b.height / 2 - (line.y + line.height / 2)) < 0.5 * Math.min(b.height, line.height) && overlap > 0.5 * Math.min(b.width, line.width);
      });
      if (match) match.readings.push({ line, weight, cut });
      else all.push({ box: line, readings: [{ line, weight, cut }] });
    }
  }
  const clean = all.filter((s) => s.readings.some((r) => !r.cut));
  const overlaps = (a: Line, b: Line) =>
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0.15 * a.height && Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x);
  const out: Line[] = [];
  for (const seen of all) {
    const { box, readings } = seen;
    // Only ever read while half hidden, and another frame shows this place properly.
    if (!clean.includes(seen) && clean.some((c) => overlaps(box, c.box))) continue;
    // Next to a gap there is no better reading, and the gap is marked anyway.
    if (!clean.includes(seen) && ((gap.before && clean.every((c) => c.box.y > box.y)) || (gap.after && clean.every((c) => c.box.y < box.y)))) continue;
    const visible = frames.filter((f) => box.y - f.offset > f.top + box.height && box.y + 2 * box.height - f.offset < f.bottom).length;
    // Seen once although many frames show this place: a misreading during motion.
    if (visible >= 4 && readings.length <= visible * 0.25) continue;
    const scores = new Map<string, number>();
    for (const r of readings) scores.set(r.line.text, (scores.get(r.line.text) ?? 0) + r.weight);
    const text = [...scores].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    const same = readings.filter((r) => r.line.text === text).map((r) => r.line);
    out.push({ ...same[0], y: median(same.map((l) => l.y)) });
  }
  // The same row can be read as one line in some frames and as two in others.
  const kept = out.filter(
    (a) => !out.some((b) => b !== a && b.key.length > a.key.length && b.key.includes(a.key) && Math.abs(a.y - b.y) < 0.5 * a.height && a.x >= b.x - a.height && a.x + a.width <= b.x + b.width + a.height),
  );
  return kept.sort((a, b) => a.y - b.y);
}

/** Lines at the same height, left to right, joined into one. */
export function rows(lines: Line[]): Line[] {
  const out: Line[][] = [];
  for (const l of lines) {
    const row = out.at(-1);
    const c = l.y + l.height / 2;
    if (row && Math.abs(row[0].y + row[0].height / 2 - c) < 0.5 * Math.min(row[0].height, l.height)) row.push(l);
    else out.push([l]);
  }
  return out.map((row) => {
    row.sort((a, b) => a.x - b.x);
    const x = row[0].x;
    const y = Math.min(...row.map((l) => l.y));
    return { ...row[0], x, y, width: Math.max(...row.map((l) => l.x + l.width)) - x, height: median(row.map((l) => l.height)), text: row.map((l) => l.text).join(' ') };
  });
}

/** Joins wrapped lines. A new paragraph starts at a bigger gap, a new text size, or when the next word would still have fitted. */
export function paragraphs(lines: Line[]): string[] {
  const all = rows(lines);
  const pitches = all.slice(1).map((l, i) => l.y - all[i].y);
  const height = median(all.map((l) => l.height));
  const pitch = median(pitches.filter((p) => p < 3 * height)) || 1.5 * height;
  const blocks: Line[][] = [];
  for (const l of all) {
    const prev = blocks.at(-1)?.at(-1);
    const gap = prev ? l.y - prev.y : 0;
    const size = prev ? l.height / prev.height : 1;
    // Boxes hug the letters, so heights vary by a third between "nose" and "Rugby".
    const usual = Math.max(pitch * 1.3, (blocks.at(-1)?.length ?? 0) > 1 ? 1.25 * (prev!.y - blocks.at(-1)!.at(-2)!.y) : 0);
    if (!prev || gap > usual || size > 1.6 || size < 0.6) blocks.push([l]);
    else blocks.at(-1)!.push(l);
  }
  return blocks.flatMap((block) => {
    const right = Math.max(...block.map((l) => l.x + l.width));
    const out: string[] = [];
    block.forEach((l, i) => {
      const prev = block[i - 1];
      if (!prev) return out.push(l.text);
      const char = prev.width / Math.max(1, prev.text.length);
      const firstWord = l.text.split(' ')[0].length;
      const fitted = prev.x + prev.width + (firstWord + 2.5) * char < right;
      const last = out.length - 1;
      if (fitted) out.push(l.text);
      else out[last] += /[\p{L}\p{N}]-$/u.test(out[last]) ? l.text : ` ${l.text}`;
    });
    return out;
  });
}
