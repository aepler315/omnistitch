/**
 * fitProvider: make a set of images acceptable to an LLM provider. Merges
 * images when there are more than the provider takes, then shrinks and
 * encodes each one under the provider's size, file and total limits.
 */
import type { EncodedImage, Frame, ImageFormat } from '../core/types';
import { linearPartition } from '../layout/justified';
import { acceptedFormats, fileBytesFor, type ProviderProfile } from '../providers';
import { compressFrame } from './compress';
import { fitSize, resizeFrame, type SizeLimits } from './size';
import { stitch } from './stitch';
import { defineTool, resolveParams, type ToolContext } from './types';

export interface FitProviderParams extends Record<string, unknown> {
  provider: string;
  size: 'recommended' | 'max';
  format: 'auto' | ImageFormat;
  quality: number;
  tooMany: 'stitch' | 'keep';
}

/** Size and byte targets for `count` images sent together to `p`. */
export function providerTargets(p: ProviderProfile, count: number, size: FitProviderParams['size']): { limits: SizeLimits; maxFileBytes: number } {
  const l = p.limits;
  const limits: SizeLimits = { maxWidth: l.maxWidth, maxHeight: l.maxHeight, maxLongSide: l.maxLongSide, maxMegapixels: l.maxMegapixels };
  const minPos = (...xs: (number | undefined)[]) => {
    const v = xs.filter((x): x is number => !!x && x > 0);
    return v.length ? Math.min(...v) : undefined;
  };
  if (l.manyImagesThreshold && count > l.manyImagesThreshold) limits.maxLongSide = minPos(limits.maxLongSide, l.manyImagesMaxSide);
  if (size === 'recommended') {
    limits.maxLongSide = minPos(limits.maxLongSide, l.recommendedLongSide);
    limits.maxMegapixels = minPos(limits.maxMegapixels, l.recommendedMegapixels);
  }
  // Leave 5% of a total budget for the prompt text and request overhead.
  const perImageOfTotal = l.maxTotalBytes ? Math.floor((l.maxTotalBytes * 0.95) / Math.max(1, count)) : undefined;
  const cap = minPos(l.maxBytes, perImageOfTotal);
  return { limits, maxFileBytes: cap ? fileBytesFor(cap, l.bytesAreBase64) : 0 };
}

async function encodeUnder(
  ctx: ToolContext,
  frame: Frame,
  format: FitProviderParams['format'],
  allowed: ImageFormat[],
  quality: number,
  maxBytes: number,
): Promise<{ frame: Frame; encoded: EncodedImage }> {
  const opts = { quality, maxBytes, minQuality: 55, allowDownscale: true, minScale: 0.1 };
  if (format !== 'auto') return compressFrame(ctx.backend, frame, { ...opts, format });
  // Auto: lossless PNG keeps text crisp; switch to a lossy format only when PNG is too big.
  if (allowed.includes('png')) {
    const png = await ctx.backend.encode(frame, 'png');
    if (!maxBytes || png.bytes.length <= maxBytes) return { frame, encoded: png };
  }
  const lossy: ImageFormat = allowed.includes('jpeg') ? 'jpeg' : allowed.includes('webp') ? 'webp' : 'png';
  return compressFrame(ctx.backend, frame, { ...opts, format: lossy });
}

export const fitProvider = defineTool<FitProviderParams>({
  id: 'fitProvider',
  name: 'Fit to provider',
  description: "Makes the images fit an LLM provider's limits: image count, resolution, file size and format.",
  category: 'output',
  arity: 'all',
  params: [
    { key: 'provider', label: 'Provider', type: 'provider', default: 'default', description: 'Default uses the provider picked in settings.' },
    {
      key: 'size',
      label: 'Resolution',
      type: 'enum',
      default: 'recommended',
      options: [
        { value: 'recommended', label: 'What the model sees' },
        { value: 'max', label: 'Largest accepted' },
      ],
      description: 'Most providers shrink big images before the model sees them; sending that size saves upload time.',
    },
    {
      key: 'format',
      label: 'Format',
      type: 'enum',
      default: 'auto',
      options: [
        { value: 'auto', label: 'Auto (PNG, JPEG if too big)' },
        { value: 'png', label: 'PNG' },
        { value: 'jpeg', label: 'JPEG' },
        { value: 'webp', label: 'WebP' },
      ],
    },
    { key: 'quality', label: 'JPEG / WebP quality', type: 'integer', default: 90, min: 40, max: 100 },
    {
      key: 'tooMany',
      label: 'More images than allowed',
      type: 'enum',
      default: 'stitch',
      options: [
        { value: 'stitch', label: 'Stitch into fewer' },
        { value: 'keep', label: 'Keep all, warn' },
      ],
    },
  ],
  async run(inputs, p, ctx) {
    const provider = ctx.providers?.(p.provider);
    if (!provider) throw new Error(`fitProvider: unknown provider "${p.provider}"`);
    const l = provider.limits;
    const warnings: string[] = [];
    const allowed = acceptedFormats(l);
    let format = p.format;
    if (format !== 'auto' && !allowed.includes(format)) {
      warnings.push(`${provider.name} does not accept ${format.toUpperCase()}; used ${allowed[0].toUpperCase()} instead.`);
      format = 'auto';
    }

    let frames = inputs;
    // Frames this tool made. Inputs belong to the pipeline and are never released here.
    const made = new Map<string, Frame>();
    const inputIds = new Set(inputs.map((f) => f.id));
    const own = (f: Frame) => {
      if (!inputIds.has(f.id)) made.set(f.id, f);
    };
    const out: Frame[] = [];
    const images: Record<string, unknown>[] = [];
    let limits: SizeLimits = {};
    let maxFileBytes = 0;
    try {
      // 1. Too many images: stitch neighbours together, keeping order.
      if (l.maxImages && frames.length > l.maxImages) {
        if (p.tooMany === 'stitch') {
          const groups = linearPartition(frames.map(() => 1), l.maxImages);
          const stitchParams = resolveParams(stitch, {});
          const next: Frame[] = [];
          for (const g of groups) {
            if (g.length === 1) next.push(frames[g[0]]);
            else {
              const merged = (await stitch.run(g.map((i) => frames[i]), stitchParams, ctx)).frames[0];
              own(merged);
              next.push(merged);
            }
          }
          warnings.push(`Stitched ${frames.length} images into ${next.length} (${provider.name} takes ${l.maxImages}).`);
          frames = next;
        } else warnings.push(`${frames.length} images, but ${provider.name} takes ${l.maxImages}.`);
      }

      // 2. Shrink and encode each image.
      ({ limits, maxFileBytes } = providerTargets(provider, frames.length, p.size));
      for (const f of frames) {
        const size = fitSize(f.width, f.height, limits);
        const resized = await resizeFrame(ctx.backend, f, size.width, size.height);
        own(resized);
        const r = await encodeUnder(ctx, resized, format, allowed, p.quality, maxFileBytes);
        r.frame.meta = { ...r.frame.meta, encoded: r.encoded };
        own(r.frame);
        out.push(r.frame);
        images.push({ width: r.frame.width, height: r.frame.height, bytes: r.encoded.bytes.length, format: r.encoded.format, quality: r.encoded.quality });
      }
    } catch (e) {
      for (const f of made.values()) ctx.backend.release?.(f);
      throw e;
    }
    const kept = new Set(out.map((f) => f.id));
    for (const [id, f] of made) if (!kept.has(id)) ctx.backend.release?.(f);
    if (warnings.length) for (const f of out) f.meta.notes = [...(f.meta.notes ?? []), ...warnings];
    return { frames: out, report: { provider: provider.id, count: out.length, maxFileBytes, limits, images, warnings } };
  },
});
