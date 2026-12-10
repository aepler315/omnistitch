import type { CompositionPlan, EncodedImage, Frame, ImageFormat, RgbaImage, TextLine } from '../core/types';

export interface PixelRequest {
  /** Downscale horizontally (rows stay exact) so analysis is cheaper. */
  maxWidth?: number;
}

export interface Pixels {
  image: RgbaImage;
  /** frame.width / image.width */
  scaleX: number;
}

/**
 * Everything platform specific. The device implementation uses Skia for
 * pixels/rendering/encoding and the native OmnistitchText module for OCR;
 * the memory backend runs anywhere (tests, Node scripts).
 */
export interface Backend {
  readonly name: string;
  /** Load an image file (uri or path) as a frame. */
  load(uri: string): Promise<Frame>;
  readPixels(frame: Frame, req?: PixelRequest): Promise<Pixels>;
  render(plan: CompositionPlan, inputs: Frame[]): Promise<Frame>;
  encode(frame: Frame, format: ImageFormat, quality?: number): Promise<EncodedImage>;
  /** On-device text recognition. Optional: engine falls back to pixel analysis only. */
  detectText?(frame: Frame): Promise<TextLine[]>;
  /** Free native memory held for a frame (no-op where not needed). */
  release?(frame: Frame): void;
}
