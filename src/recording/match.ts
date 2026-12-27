/** Finds how far the page has scrolled by matching lines of text between video frames. */
import type { TextLine } from '../engine/core/types';

export interface Line {
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  /** Lower case, letters and digits only: OCR is least steady about spaces and punctuation. */
  key: string;
  confidence: number;
}

export const toLines = (lines: TextLine[]): Line[] =>
  lines
    .filter((l) => l.text?.trim() && l.box.height > 0)
    .map((l) => {
      const text = l.text!.trim().replace(/\s+/g, ' ');
      return { ...l.box, text, key: text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') || text, confidence: l.confidence ?? 0.5 };
    });

/** 1 = same text, 0 = nothing in common (edit distance over the longer length). */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  const max = Math.max(a.length, b.length);
  if (!max || Math.min(a.length, b.length) < max * 0.6) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[b.length] / max;
}

export const SIMILAR = 0.75;

export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
}

interface Vote {
  offset: number;
  weight: number;
  line: Line;
}

/** The offset most lines agree on, or null when too few do. */
function elect(votes: Vote[], tolerance: number, near: number, span: number): number | null {
  votes.sort((a, b) => a.offset - b.offset);
  let best: { score: number; offset: number } | null = null;
  for (let i = 0; i < votes.length; i++) {
    const group: Vote[] = [];
    const seen = new Set<Line>();
    let weight = 0;
    for (let j = i; j < votes.length && votes[j].offset - votes[i].offset <= tolerance; j++) {
      group.push(votes[j]);
      if (!seen.has(votes[j].line)) weight += votes[j].weight;
      seen.add(votes[j].line);
    }
    // One match could be a word that simply appears twice.
    if (seen.size < 2 && weight < 15) continue;
    const offset = median(group.map((v) => v.offset));
    // Between equal matches (repeated text), the smaller movement is more likely.
    const score = weight * (1 - 0.1 * Math.min(1, Math.abs(offset - near) / span));
    if (!best || score > best.score) best = { score, offset };
  }
  return best?.offset ?? null;
}

/**
 * Offset that places `lines` (screen coordinates) on the page made of `page`
 * lines (page coordinates): pageY = screenY + offset.
 */
export function findOffset(lines: Line[], page: Line[], near: number, frameHeight: number): number | null {
  const tolerance = Math.max(3, 0.4 * median(lines.map((l) => l.height)));
  const collect = (from: Line[], fuzzy: boolean): Vote[] => {
    const votes: Vote[] = [];
    for (const l of from) {
      for (const p of page) {
        if (Math.abs(p.x - l.x) > Math.max(l.height * 2, 0.5 * Math.min(l.width, p.width))) continue;
        if (fuzzy ? Math.abs(p.y - (l.y + near)) > 1.5 * frameHeight || similarity(l.key, p.key) < SIMILAR : l.key !== p.key) continue;
        votes.push({ offset: p.y - l.y, weight: Math.min(40, l.key.length), line: l });
      }
    }
    return votes;
  };
  const centre = (l: Line) => (l.y + l.height / 2) / frameHeight;
  // Bars at the top and bottom stand still while the page moves, so ask the middle of the screen first.
  const middle = lines.filter((l) => centre(l) > 0.15 && centre(l) < 0.85);
  for (const fuzzy of [false, true]) {
    const offset = elect(collect(middle, fuzzy), tolerance, near, frameHeight);
    if (offset !== null) return offset;
  }
  const offset = elect(collect(lines, true), tolerance, near, frameHeight);
  // Only the outer lines match, and in the same place: those are bars, not the page.
  if (offset !== null && middle.length && Math.abs(offset - near) <= tolerance) return null;
  return offset;
}

/** Same text in the same place on the screen. */
export const samePlace = (a: Line, b: Line, minSimilarity = SIMILAR): boolean =>
  Math.abs(a.y - b.y) < 0.35 * Math.min(a.height, b.height) && Math.abs(a.x - b.x) < 2 * a.height && similarity(a.key, b.key) >= minSimilarity;
