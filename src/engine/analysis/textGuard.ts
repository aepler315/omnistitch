/**
 * Text protection: turns OCR text-line boxes (Apple Vision / ML Kit on
 * device) into a mask of rows a cut must never pass through.
 */
import type { TextLine } from '../core/types';

export interface TextGuardOptions {
  /** Extra margin above/below each line, as a fraction of the line height. */
  padRatio?: number;
}

/**
 * Drop OCR boxes that can't be a line of text (huge boxes on photos). Must be
 * applied in the frame's own orientation, before any transposition.
 */
export function filterTextNoise(lines: TextLine[], frameWidth: number, maxRatio = 0.25): TextLine[] {
  return lines.filter((l) => l.box.height > 0 && l.box.height <= maxRatio * frameWidth);
}

/**
 * Mask of rows covered by text lines (1 = protected). `lines` are in strip
 * coordinates; `offsetY` shifts them (used when concatenating images).
 */
export function textMask(
  lines: TextLine[],
  height: number,
  opts: TextGuardOptions = {},
  into?: Uint8Array,
  offsetY = 0,
): Uint8Array {
  const mask = into ?? new Uint8Array(height);
  const padRatio = opts.padRatio ?? 0.12;
  for (const line of lines) {
    const h = line.box.height;
    if (h <= 0) continue;
    // Pad by the text's own line height. In transposed (wide-image) analysis the box is
    // rotated, so the line height is the smaller side, not box.height.
    const pad = Math.max(1, Math.round(Math.min(h, line.box.width) * padRatio));
    const y0 = Math.max(0, Math.floor(offsetY + line.box.y - pad));
    const y1 = Math.min(mask.length, Math.ceil(offsetY + line.box.y + h + pad));
    for (let y = y0; y < y1; y++) mask[y] = 1;
  }
  return mask;
}

/** True if the cut between row y-1 and row y would pass through a text line. */
export function cutsText(lines: TextLine[], y: number, offsetY = 0): boolean {
  return lines.some((l) => offsetY + l.box.y < y && y < offsetY + l.box.y + l.box.height);
}
