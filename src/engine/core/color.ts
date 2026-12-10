import type { Rgba } from './types';

export function parseColor(input: string | Rgba): Rgba {
  if (Array.isArray(input)) return input;
  const s = input.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3,4}$/i.test(s)) {
    const c = s.split('').map((ch) => parseInt(ch + ch, 16));
    return [c[0], c[1], c[2], c.length === 4 ? c[3] : 255];
  }
  if (/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(s)) {
    const n = (i: number) => parseInt(s.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), s.length === 8 ? n(6) : 255];
  }
  throw new Error(`Unsupported colour: ${input}`);
}

export function colorToHex([r, g, b, a]: Rgba): string {
  const h = (n: number) => Math.round(n).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}${a === 255 ? '' : h(a)}`;
}

export function luminance([r, g, b]: Rgba): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** A neutral divider colour that contrasts with the given background. */
export function contrastingDivider(bg: Rgba): Rgba {
  return luminance(bg) > 128 ? [150, 150, 150, 255] : [110, 110, 110, 255];
}
