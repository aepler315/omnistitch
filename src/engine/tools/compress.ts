/** Output tools: compress to a byte budget, and fit to provider limits. */
import type { Backend } from '../backends/backend';
import type { EncodedImage, Frame, ImageFormat } from '../core/types';
import { fitSize, resizeFrame, type SizeLimits } from './size';
import { defineTool } from './types';

export interface CompressOptions {
  format: ImageFormat;
  quality: number;
  maxBytes: number;
  minQuality: number;
  allowDownscale: boolean;
  minScale: number;
}

/**
 * Encode `frame` under `maxBytes`: first search quality (lossy formats), then
 * downscale if even the minimum quality is too large.
 */
export async function compressFrame(
  backend: Backend,
  frame: Frame,
  o: CompressOptions,
): Promise<{ frame: Frame; encoded: EncodedImage; attempts: number }> {
  const lossy = o.format !== 'png';
  let attempts = 0;
  const enc = async (f: Frame, q: number) => {
    attempts++;
    return backend.encode(f, o.format, lossy ? q : undefined);
  };
  let current = frame;
  let first = await enc(current, o.quality);
  if (!o.maxBytes || first.bytes.length <= o.maxBytes) return { frame: current, encoded: first, attempts };

  for (let pass = 0; pass < 8; pass++) {
    let best: EncodedImage | null = null;
    if (lossy) {
      let lo = o.minQuality;
      let hi = o.quality;
      const atMin = await enc(current, lo);
      if (atMin.bytes.length <= o.maxBytes) {
        best = atMin;
        // Binary search the highest quality that fits.
        while (hi - lo > 2) {
          const mid = Math.round((lo + hi) / 2);
          const e = await enc(current, mid);
          if (e.bytes.length <= o.maxBytes) {
            best = e;
            lo = mid;
          } else hi = mid;
        }
      } else first = atMin;
    }
    if (best) return { frame: current, encoded: best, attempts };
    if (!o.allowDownscale) throw new Error(`Cannot compress below ${o.maxBytes} bytes without downscaling`);
    const currentScale = current.width / frame.width;
    if (currentScale <= o.minScale + 1e-9) {
      if (current !== frame) backend.release?.(current);
      throw new Error(`Cannot reach ${o.maxBytes} bytes above minimum scale ${o.minScale}`);
    }
    const ratio = Math.sqrt(o.maxBytes / first.bytes.length) * 0.95;
    // Never jump below the smallest allowed size; try it before giving up.
    const scale = Math.max(o.minScale, Math.max(ratio, 0.5) * currentScale);
    const size = fitSize(frame.width, frame.height, { scale });
    const next = await resizeFrame(backend, frame, size.width, size.height);
    if (current !== frame) backend.release?.(current);
    current = next;
    first = await enc(current, o.quality);
    if (first.bytes.length <= o.maxBytes) return { frame: current, encoded: first, attempts };
  }
  throw new Error('compress: gave up after 8 downscale passes');
}

const formatParam = {
  key: 'format',
  label: 'Format',
  type: 'enum' as const,
  default: 'jpeg',
  options: [
    { value: 'jpeg', label: 'JPEG' },
    { value: 'png', label: 'PNG' },
    { value: 'webp', label: 'WebP' },
  ],
};

export const compress = defineTool<{ format: ImageFormat; quality: number; maxBytes: number; minQuality: number; allowDownscale: boolean; minScale: number }>({
  id: 'compress',
  name: 'Compress',
  description: 'Encodes the image as JPEG, PNG or WebP, under a file-size limit if set.',
  category: 'output',
  arity: 'each',
  params: [
    formatParam,
    { key: 'quality', label: 'Quality', type: 'integer', default: 88, min: 1, max: 100 },
    { key: 'maxBytes', label: 'Max file size (0 = none)', type: 'integer', default: 0, min: 0, unit: 'bytes' },
    { key: 'minQuality', label: 'Lowest quality allowed', type: 'integer', default: 55, min: 1, max: 100 },
    { key: 'allowDownscale', label: 'Shrink if needed', type: 'boolean', default: true },
    { key: 'minScale', label: 'Smallest scale allowed', type: 'number', default: 0.25, min: 0.01, max: 1, step: 0.05 },
  ],
  async run([frame], p, ctx) {
    const r = await compressFrame(ctx.backend, frame, p);
    r.frame.meta = { ...r.frame.meta, encoded: r.encoded };
    return {
      frames: [r.frame],
      report: { bytes: r.encoded.bytes.length, quality: r.encoded.quality, width: r.frame.width, height: r.frame.height, attempts: r.attempts },
    };
  },
});

export interface FitLimits extends SizeLimits {
  maxBytes?: number;
  format?: ImageFormat;
}

/** Resize + compress so the image meets a provider's limits. Step 2 builds provider profiles on this. */
export const fitLimits = defineTool<{ maxWidth: number; maxHeight: number; maxLongSide: number; maxMegapixels: number; maxBytes: number; format: ImageFormat; quality: number }>({
  id: 'fitLimits',
  name: 'Fit to limits',
  description: 'Shrinks and compresses the image so it fits resolution and file-size limits.',
  category: 'output',
  arity: 'each',
  params: [
    { key: 'maxWidth', label: 'Max width (0 = none)', type: 'integer', default: 0, min: 0, unit: 'px' },
    { key: 'maxHeight', label: 'Max height (0 = none)', type: 'integer', default: 0, min: 0, unit: 'px' },
    { key: 'maxLongSide', label: 'Max long side (0 = none)', type: 'integer', default: 0, min: 0, unit: 'px' },
    { key: 'maxMegapixels', label: 'Max megapixels (0 = none)', type: 'number', default: 0, min: 0, step: 0.1, unit: 'MP' },
    { key: 'maxBytes', label: 'Max file size (0 = none)', type: 'integer', default: 0, min: 0, unit: 'bytes' },
    formatParam,
    { key: 'quality', label: 'Quality', type: 'integer', default: 88, min: 1, max: 100 },
  ],
  async run([frame], p, ctx) {
    const size = fitSize(frame.width, frame.height, p);
    const resized = await resizeFrame(ctx.backend, frame, size.width, size.height);
    let r: Awaited<ReturnType<typeof compressFrame>>;
    try {
      r = await compressFrame(ctx.backend, resized, {
        format: p.format,
        quality: p.quality,
        maxBytes: p.maxBytes,
        minQuality: 55,
        allowDownscale: true,
        minScale: 0.1,
      });
    } catch (e) {
      if (resized !== frame) ctx.backend.release?.(resized);
      throw e;
    }
    // compressFrame keeps its input; drop our internal resize if compression replaced it.
    if (resized !== frame && r.frame !== resized) ctx.backend.release?.(resized);
    r.frame.meta = { ...r.frame.meta, encoded: r.encoded };
    return { frames: [r.frame], report: { width: r.frame.width, height: r.frame.height, bytes: r.encoded.bytes.length, quality: r.encoded.quality } };
  },
});
