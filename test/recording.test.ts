/** Text from screen recordings: following the scroll and joining the text. OCR is simulated, with typical mistakes. */
import { describe, expect, it } from 'vitest';
import type { TextLine } from '../src/engine';
import { GAP } from '../src/recording/assemble';
import { similarity } from '../src/recording/match';
import { readRecording, type FrameText, type RecordingSource } from '../src/recording/readRecording';

const W = 1080;
const H = 2400;
const TOP = 200;
const BOTTOM = 2250;
const LINE = 40;
const PITCH = 64;
const CHAR = 20;
const COLUMN = 1000;

const WORDS = 'the river turns under old bridges where lamps shine over quiet water and people walk home slowly after work while small boats drift past stone walls toward open fields that smell of rain grass smoke bread'.split(' ');
function random(seed: number) {
  let s = seed;
  return () => (s = (s * 48271) % 2147483647) / 2147483647;
}

/** Paragraphs of made-up prose, and the wrapped lines they make on a phone. */
function makePage(paragraphs: number, seed = 7) {
  const rnd = random(seed);
  const texts = Array.from({ length: paragraphs }, () => {
    const words = Array.from({ length: 30 + Math.floor(rnd() * 40) }, () => WORDS[Math.floor(rnd() * WORDS.length)]);
    return `${words[0][0].toUpperCase()}${words.join(' ').slice(1)}.`;
  });
  const lines: { y: number; text: string }[] = [];
  let y = TOP + 40;
  for (const t of texts) {
    let line = '';
    for (const w of t.split(' ')) {
      if ((line.length + 1 + w.length) * CHAR > COLUMN) {
        lines.push({ y, text: line });
        y += PITCH;
        line = w;
      } else line = line ? `${line} ${w}` : w;
    }
    lines.push({ y, text: line });
    y += PITCH + 50;
  }
  return { texts, lines, height: y };
}

interface PhoneOptions {
  scroll: (ms: number) => number;
  durationMs: number;
  bars?: boolean;
  /** Chance that a letter is misread. */
  errors?: number;
  /** Replaces the whole screen at some times. */
  screen?: (ms: number) => TextLine[] | undefined;
}

function phone(page: { lines: { y: number; text: string }[] }, o: PhoneOptions): RecordingSource & { reads: number[] } {
  const reads: number[] = [];
  return {
    durationMs: o.durationMs,
    reads,
    async readAt(ms): Promise<FrameText> {
      reads.push(ms);
      const special = o.screen?.(ms);
      if (special) return { width: W, height: H, lines: special };
      const rnd = random(ms * 31 + 17);
      const misread = (t: string) => [...t].map((c) => (rnd() < (o.errors ?? 0) ? 'liao'[Math.floor(rnd() * 4)] : c)).join('');
      const out: TextLine[] = [];
      const add = (x: number, y: number, text: string, confidence = 0.9) =>
        out.push({ box: { x: x + rnd() * 2, y: y + rnd() * 3 - 1.5, width: text.length * CHAR, height: LINE + rnd() * 6 - 3 }, text: misread(text), confidence });
      const top = o.bars === false ? 0 : TOP;
      const bottom = o.bars === false ? H : BOTTOM;
      if (o.bars !== false) {
        add(60, 40, `9:4${Math.floor(ms / 20000)}`);
        add(400, 120, 'River Notes');
        add(100, 2300, 'Home');
        add(500, 2300, 'Search');
        add(850, 2300, 'Profile');
      }
      const s = o.scroll(ms);
      for (const l of page.lines) {
        const y = l.y - s;
        if (y + LINE < top + 8 || y > bottom - 8) continue;
        // A line half hidden by a bar is read badly.
        if (y < top || y + LINE > bottom) add(40, Math.max(top, y), l.text.replace(/[aeo]/g, 'c').slice(0, -3), 0.4);
        else add(40, y, l.text);
      }
      return { width: W, height: H, lines: out };
    },
  };
}

const steady = (speed: number, max: number) => (ms: number) => Math.min(max, Math.max(0, (ms - 800) * speed));

describe('text from a scrolling recording', () => {
  it('reads a long page exactly once, in order, as paragraphs', async () => {
    const page = makePage(14);
    const max = page.height - BOTTOM;
    const src = phone(page, { scroll: steady(0.9, max), durationMs: max / 0.9 + 2000 });
    const r = await readRecording(src);
    expect(r.gaps).toBe(0);
    expect(r.text.split('\n\n')).toEqual(page.texts);
    expect(r.lines.split('\n')).toEqual(page.lines.map((l) => l.text));
    // About half a screen per read, not every frame.
    expect(src.reads.length).toBeLessThan(40);
  });

  it('copes with misread letters', async () => {
    const page = makePage(10, 11);
    const max = page.height - BOTTOM;
    const r = await readRecording(phone(page, { scroll: steady(0.8, max), durationMs: max / 0.8 + 2000, errors: 0.015 }));
    expect(r.gaps).toBe(0);
    expect(r.lines.split('\n')).toHaveLength(page.lines.length);
    expect(similarity(r.text, page.texts.join('\n\n'))).toBeGreaterThan(0.98);
  });

  it('handles pauses, flicks and scrolling back', async () => {
    const page = makePage(16, 5);
    const max = page.height - BOTTOM;
    // Flicks of 1500 px in 250 ms, a rest after each, and one step back up.
    const stops = [0, 1500, 3000, 2200, 3700, 5200, 6700, 8200].map((s) => Math.min(s, max));
    while (stops.at(-1)! < max) stops.push(Math.min(max, stops.at(-1)! + 1500));
    const scroll = (ms: number) => {
      const i = Math.floor(ms / 1500);
      const from = stops[Math.min(i, stops.length - 1)];
      const to = stops[Math.min(i + 1, stops.length - 1)];
      return from + (to - from) * Math.min(1, Math.max(0, ((ms % 1500) - 1250) / 250));
    };
    const r = await readRecording(phone(page, { scroll, durationMs: stops.length * 1500 + 500 }));
    expect(r.gaps).toBe(0);
    expect(r.text.split('\n\n')).toEqual(page.texts);
  });

  it('works without bars', async () => {
    const page = makePage(8, 3);
    const max = page.height - H;
    const r = await readRecording(phone(page, { scroll: steady(1, max), durationMs: max + 2000, bars: false }));
    expect(r.text.split('\n\n')).toEqual(page.texts);
  });

  it('keeps everything when nothing scrolls', async () => {
    const page = makePage(2);
    const r = await readRecording(phone(page, { scroll: () => 0, durationMs: 3000, bars: false }));
    expect(r.text.split('\n\n')).toEqual(page.texts);
    expect(r.gaps).toBe(0);
  });

  it('marks a place it could not follow instead of guessing', async () => {
    const page = makePage(16, 9);
    const max = page.height - BOTTOM;
    // The page jumps by more than a screen between two frames.
    const scroll = (ms: number) => (ms < 4000 ? 0 : Math.min(max, 3500 + Math.max(0, ms - 7000)));
    const r = await readRecording(phone(page, { scroll, durationMs: 14000 }));
    expect(r.gaps).toBe(1);
    expect(r.text).toContain(`\n\n${GAP}\n\n`);
    expect(r.text.startsWith(page.texts[0])).toBe(true);
    expect(r.text.endsWith(page.texts.at(-1)!)).toBe(true);
  });

  it('skips a blurred frame and leaves out the notification shade at the end', async () => {
    const page = makePage(12, 21);
    const max = page.height - BOTTOM;
    const duration = max / 0.9 + 3000;
    const shade: TextLine[] = ['Screen recorder', 'Recording screen', 'Tap to stop'].map((text, i) => ({ box: { x: 80, y: 300 + i * 90, width: 400, height: 42 }, text, confidence: 0.9 }));
    const screen = (ms: number) => (ms > duration - 700 ? shade : ms > 3000 && ms < 3200 ? [] : undefined);
    const r = await readRecording(phone(page, { scroll: steady(0.9, max), durationMs: duration, screen }));
    expect(r.gaps).toBe(0);
    expect(r.trimmed).toBe(true);
    expect(r.text.split('\n\n')).toEqual(page.texts);
  });

  it('leaves out garbage read during a long animation, and marks the gap once', async () => {
    const page = makePage(24, 8);
    const max = page.height - BOTTOM;
    const screen = (ms: number): TextLine[] | undefined => {
      if (ms < 4000 || ms > 6500) return undefined;
      const rnd = random(ms + 3);
      return Array.from({ length: 8 }, (_, i) => ({ box: { x: 40, y: 300 + i * 200 + rnd() * 90, width: 500, height: 40 }, text: Array.from({ length: 20 }, () => String.fromCharCode(97 + Math.floor(rnd() * 26))).join(''), confidence: 0.3 }));
    };
    const src = phone(page, { scroll: steady(0.9, max), durationMs: max / 0.9 + 2000, screen });
    const r = await readRecording(src);
    expect(r.gaps).toBe(1);
    expect(r.text.startsWith(page.texts[0])).toBe(true);
    expect(r.text.endsWith(page.texts.at(-1)!)).toBe(true);
    const known = new Set(page.lines.map((l) => l.text));
    expect(r.lines.split('\n').filter((l) => l && l !== GAP && !known.has(l))).toEqual([]);
    expect(src.reads.length).toBeLessThan(350);
  });

  it('keeps a short last part of the same app after a break', async () => {
    const page = makePage(16, 9);
    const max = page.height - BOTTOM;
    const r = await readRecording(phone(page, { scroll: (ms) => (ms < 6000 ? 0 : max), durationMs: 7500 }));
    expect(r.gaps).toBe(1);
    expect(r.trimmed).toBe(false);
    expect(r.text.endsWith(page.texts.at(-1)!)).toBe(true);
  });

  it('is not confused by repeated lines', async () => {
    const page = makePage(12, 33);
    page.lines.forEach((l, i) => {
      if (i % 6 === 5) l.text = 'Read more';
    });
    const max = page.height - BOTTOM;
    const r = await readRecording(phone(page, { scroll: steady(0.9, max), durationMs: max / 0.9 + 2000 }));
    expect(r.lines.split('\n')).toEqual(page.lines.map((l) => l.text));
  });

  it('returns empty text for a recording without text, and stops when cancelled', async () => {
    const blank: RecordingSource = { durationMs: 5000, readAt: async () => ({ width: W, height: H, lines: [] }) };
    expect((await readRecording(blank)).text).toBe('');
    const signal = { aborted: false };
    const src = phone(makePage(12), { scroll: steady(0.5, 5000), durationMs: 20000 });
    const run = readRecording(src, { signal, onProgress: (p) => void (p > 0.2 && (signal.aborted = true)) });
    await expect(run).rejects.toThrow();
    expect(src.reads.at(-1)!).toBeLessThan(8000);
  });
});
