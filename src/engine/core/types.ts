/**
 * Core data types for the OmniStitch image engine.
 *
 * The engine is split in two layers:
 *  - Planning (pure TypeScript, platform independent): analyses pixels and
 *    produces CompositionPlans describing how output images are assembled.
 *  - Backends (platform specific): decode/encode files, read pixels, execute
 *    plans (Skia on device, the in-memory raster backend in tests/Node).
 */

/** Raw 8-bit RGBA pixels, row-major, no padding. */
export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A line of text found by on-device OCR, in pixel coordinates of its frame. */
export interface TextLine {
  box: Rect;
  text?: string;
  confidence?: number;
}

/** RGBA colour, each channel 0-255. */
export type Rgba = [number, number, number, number];

export type ImageFormat = 'png' | 'jpeg' | 'webp';

export interface EncodedImage {
  format: ImageFormat;
  bytes: Uint8Array;
  quality?: number;
}

/**
 * A frame is an image flowing through a pipeline. Its pixels live in the
 * backend (a Skia image on device, an RgbaImage in memory); tools only see
 * its size and metadata and ask the backend for pixels when they need them.
 */
export interface Frame {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  meta: FrameMeta;
}

export interface FrameMeta {
  /** Original file uri, if this frame is an unmodified input. */
  sourceUri?: string;
  /** Frames sliced from the same source share a group id, in order. */
  group?: string;
  groupIndex?: number;
  /** Cached OCR result in this frame's coordinates. */
  textLines?: TextLine[];
  /** Set by compress/export tools; dropped whenever pixels change. */
  encoded?: EncodedImage;
  /** Free-form notes tools leave for the UI (e.g. "cut through image at y=…"). */
  notes?: string[];
}

/**
 * A blit copies a source rectangle of an input frame to a destination
 * rectangle of the output. Different src/dst sizes mean scaling.
 */
export interface Blit {
  input: number;
  src: Rect;
  dst: Rect;
}

export interface Fill {
  rect: Rect;
  color: Rgba;
}

/** Declarative description of an output image, executed by a backend. */
export interface CompositionPlan {
  width: number;
  height: number;
  background: Rgba;
  fills: Fill[];
  blits: Blit[];
}
