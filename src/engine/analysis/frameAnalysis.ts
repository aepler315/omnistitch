/**
 * Helpers that fetch pixels/OCR for a frame through the backend and turn
 * them into a cut analysis, optionally in transposed orientation.
 */
import { transposeRect } from '../core/plan';
import { shrinkWidth, transposeImage } from '../core/raster';
import type { Frame, TextLine } from '../core/types';
import type { ToolContext } from '../tools/types';
import { computeRowProfile, type RowProfile, type RowProfileOptions } from './rowProfile';
import { filterTextNoise } from './textGuard';

export async function frameTextLines(frame: Frame, ctx: ToolContext): Promise<TextLine[]> {
  if (!ctx.useText || !ctx.backend.detectText) return [];
  if (!frame.meta.textLines) {
    try {
      // Noise filter runs here, in the frame's own orientation, before any transposition.
      frame.meta.textLines = filterTextNoise(await ctx.backend.detectText(frame), frame.width);
    } catch (e) {
      ctx.log?.(`Text detection failed, using pixel analysis only: ${String(e)}`);
      frame.meta.textLines = [];
    }
  }
  return frame.meta.textLines;
}

export interface OrientedAnalysis {
  profile: RowProfile;
  /** OCR lines in oriented coordinates. */
  textLines: TextLine[];
  /** Oriented size (width = across the strip, height = along it). */
  width: number;
  height: number;
}

/** Profile along the strip direction. transposed=true analyses columns instead of rows. */
export async function analyzeFrame(frame: Frame, ctx: ToolContext, transposed = false, profileOpts: RowProfileOptions = {}): Promise<OrientedAnalysis> {
  const lines = await frameTextLines(frame, ctx);
  if (!transposed) {
    const { image } = await ctx.backend.readPixels(frame, { maxWidth: ctx.analysisWidth });
    return { profile: computeRowProfile(image, profileOpts), textLines: lines, width: frame.width, height: frame.height };
  }
  const { image } = await ctx.backend.readPixels(frame);
  const t = shrinkWidth(transposeImage(image), ctx.analysisWidth).image;
  return {
    profile: computeRowProfile(t, profileOpts),
    textLines: lines.map((l) => ({ ...l, box: transposeRect(l.box) })),
    width: frame.height,
    height: frame.width,
  };
}
