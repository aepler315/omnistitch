/**
 * Reads the text of a page from a screen recording of someone scrolling it.
 *
 * Read a frame, find where its lines sit on the page so far, jump ahead to
 * when about half a screen of new text should be visible, repeat. When a jump
 * leaves nothing in common (a fast flick), look in between.
 */
import type { TextLine } from '../engine/core/types';
import { PipelineAborted } from '../engine/pipeline';
import { assemble, type Section, type RecordingText } from './assemble';
import { findOffset, samePlace, toLines, type Line } from './match';

export interface FrameText {
  /** Pixel size of the frame; 0 when there is no frame at this time. */
  width: number;
  height: number;
  lines: TextLine[];
}

export interface RecordingSource {
  durationMs: number;
  /** Recognised text of the frame shown at this time. */
  readAt(ms: number): Promise<FrameText>;
}

export interface ReadOptions {
  signal?: { aborted: boolean };
  /** 0 to 1. */
  onProgress?: (done: number) => void | Promise<void>;
}

const MAX_STEP = 800;
const MIN_STEP = 40;
/** A screen that shows up this briefly at either end is the recorder being started or stopped. */
const EDGE_MS = 2500;

export async function readRecording(source: RecordingSource, o: ReadOptions = {}): Promise<RecordingText> {
  const end = Math.max(0, Math.floor(source.durationMs) - 60);
  const cache = new Map<number, { width: number; height: number; lines: Line[] }>();
  const read = async (ms: number) => {
    const t = Math.round(ms);
    let f = cache.get(t);
    if (!f) {
      if (o.signal?.aborted) throw new PipelineAborted();
      const r = await source.readAt(t);
      if (o.signal?.aborted) throw new PipelineAborted();
      f = { width: r.width, height: r.height, lines: toLines(r.lines) };
      cache.set(t, f);
    }
    return f;
  };

  const sections: Section[] = [];
  let t = 0;
  // Each pass follows one stretch of continuous scrolling.
  while (t <= end) {
    let frame = await read(t);
    if (!frame.lines.length) {
      if (t === end) break;
      t = Math.min(end, t + 400);
      continue;
    }
    const section: Section = { startMs: t, endMs: t, frames: [{ offset: 0, height: frame.height, width: frame.width, lines: frame.lines }] };
    sections.push(section);
    let page: Line[] = [...frame.lines];
    const bars: Line[] = [];
    let offset = 0;
    let step = 400;
    let still = 0;

    const place = (f: typeof frame) => {
      const moving = f.lines.filter((l) => !bars.some((b) => samePlace(l, b, 0.6)));
      return findOffset(moving, page, offset, f.height);
    };

    while (t < end) {
      await o.onProgress?.(t / Math.max(1, end));
      let at = Math.min(end, t + step);
      let next = await read(at);
      let found = place(next);
      while (found === null && at - t > MIN_STEP) {
        at = t + Math.max(MIN_STEP, Math.floor((at - t) / 2));
        next = await read(at);
        found = place(next);
      }
      // Perhaps only this frame is unreadable (motion blur, a pop-up): look a little further.
      for (const ahead of [120, 250, 500, 1000]) {
        if (found !== null || t + ahead > end) break;
        at = t + ahead;
        next = await read(at);
        found = place(next);
      }
      if (found === null) {
        t = Math.min(end, t + 2 * MIN_STEP);
        break;
      }

      const shift = Math.abs(found - offset);
      const lineHeight = next.lines[0]?.height ?? 20;
      if (shift > 1.5 * lineHeight) {
        const last = frame.lines;
        const fixed = next.lines.filter((l) => !bars.some((b) => samePlace(l, b, 0.6)) && last.some((p) => samePlace(l, p)));
        if (fixed.length) {
          bars.push(...fixed);
          // They were taken for page text before; forget those copies.
          page = page.filter((p) => !fixed.some((b) => samePlace({ ...p, y: p.y - offset }, b)));
        }
      }
      still = shift < 3 ? still + 1 : 0;
      if (still < 3) section.frames.push({ offset: found, height: next.height, width: next.width, lines: next.lines });
      for (const l of next.lines) {
        if (bars.some((b) => samePlace(l, b, 0.6))) continue;
        const y = l.y + found;
        if (!page.some((p) => Math.abs(p.y - y) < 0.5 * l.height && Math.abs(p.x - l.x) < 2 * l.height)) page.push({ ...l, y });
      }
      const elapsed = at - t;
      step = shift < 0.05 * next.height ? Math.min(MAX_STEP, elapsed * 1.6 + 40) : Math.min(MAX_STEP, Math.max(80, (elapsed * 0.4 * next.height) / shift));
      for (const k of cache.keys()) if (k <= at) cache.delete(k);
      t = at;
      offset = found;
      frame = next;
      section.endMs = t;
    }
    if (t >= end) {
      // The last frame may still belong to a new, unread screen.
      if (section.endMs < end) addSingle(sections, await read(end), end);
      break;
    }
  }
  await o.onProgress?.(1);
  return assemble(trimEnds(sections, end));
}

function addSingle(sections: Section[], f: { width: number; height: number; lines: Line[] }, at: number) {
  if (f.lines.length) sections.push({ startMs: at, endMs: at, frames: [{ offset: 0, ...f }] });
}

/** Drops brief other screens at the start and end, such as the notification shade when stopping. */
function trimEnds(sections: Section[], end: number): { sections: Section[]; trimmed: boolean } {
  // A single frame that fits nothing around it is an animation or blur. The gap it leaves is still marked.
  const kept = sections.some((s) => s.frames.length > 1) ? sections.filter((s) => s.frames.length > 1) : [...sections];
  const steady = kept.length;
  const longest = Math.max(0, ...kept.map((s) => s.endMs - s.startMs));
  // The same title or tab bar means it is still the same app, so part of the page.
  const sameApp = (a: Section, b: Section) =>
    a.frames[0].lines.some((l) => /\p{L}{4}/u.test(l.key) && b.frames[0].lines.some((m) => samePlace(l, m)));
  const brief = (s: Section, span: number, next: Section) => span <= EDGE_MS && s.endMs - s.startMs < longest && !sameApp(s, next);
  while (kept.length > 1 && brief(kept[0], kept[0].endMs, kept[1])) kept.shift();
  while (kept.length > 1 && brief(kept[kept.length - 1], end - kept[kept.length - 1].startMs, kept[kept.length - 2])) kept.pop();
  return { sections: kept, trimmed: kept.length < steady };
}
