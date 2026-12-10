/**
 * Provider profiles describe what an LLM provider accepts. The engine only
 * needs the limits; the settings layer stores profiles and built-in defaults.
 * Every limit is optional: a missing (or 0) limit means "no limit".
 */
import type { ImageFormat } from './core/types';

export const MB = 1024 * 1024;

export interface ProviderLimits {
  /** Hard caps: the provider rejects images over these. */
  maxWidth?: number;
  maxHeight?: number;
  maxLongSide?: number;
  maxMegapixels?: number;
  /** Largest file per image. */
  maxBytes?: number;
  /** Largest total of all images in one request or message. */
  maxTotalBytes?: number;
  /** Byte limits are measured on the base64 text (4/3 of the file), as most APIs do. */
  bytesAreBase64?: boolean;
  /** Most images per request or message. */
  maxImages?: number;
  /** Above this many images, a stricter long-side cap applies (e.g. Claude: over 20 images, 3000 px). */
  manyImagesThreshold?: number;
  manyImagesMaxSide?: number;
  /**
   * Soft limits: the provider downscales anything larger before the model sees
   * it, so sending more pixels only costs upload time. Used when fitting to the
   * "recommended" size.
   */
  recommendedLongSide?: number;
  recommendedMegapixels?: number;
  /** Accepted formats. Empty or missing = any format the engine writes. */
  formats?: ImageFormat[];
}

export interface ProviderProfile {
  id: string;
  name: string;
  /** Short note shown under the name (which plan or API, where limits come from). */
  notes?: string;
  /** Link to the provider's documentation for these limits. */
  source?: string;
  builtin?: boolean;
  limits: ProviderLimits;
}

/** Resolves a provider id ('default' = the user's default provider). */
export type ProviderResolver = (id: string) => ProviderProfile | undefined;

export const ALL_FORMATS: ImageFormat[] = ['png', 'jpeg', 'webp'];

export function acceptedFormats(l: ProviderLimits): ImageFormat[] {
  const f = (l.formats ?? []).filter((x) => ALL_FORMATS.includes(x));
  return f.length ? f : ALL_FORMATS;
}

/** File bytes allowed for a byte limit, accounting for base64 overhead. */
export function fileBytesFor(limit: number, base64: boolean | undefined): number {
  return base64 ? Math.floor((limit * 3) / 4) - 4 : limit;
}
