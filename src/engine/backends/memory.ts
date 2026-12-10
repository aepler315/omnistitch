/**
 * In-memory backend: frames are plain RgbaImages, plans execute in TS.
 * Encoding/decoding and OCR are injected so the same backend works with
 * sharp (Node), a fake OCR (tests), or anything else.
 */
import { renderPlan, shrinkWidth } from '../core/raster';
import { validatePlan } from '../core/plan';
import type { CompositionPlan, EncodedImage, Frame, ImageFormat, RgbaImage, TextLine } from '../core/types';
import type { Backend, PixelRequest, Pixels } from './backend';

export interface Codec {
  decode(uri: string): Promise<RgbaImage>;
  encode(img: RgbaImage, format: ImageFormat, quality?: number): Promise<Uint8Array>;
}

export type TextDetector = (img: RgbaImage, frame: Frame) => Promise<TextLine[]>;

let counter = 0;

export class MemoryBackend implements Backend {
  readonly name = 'memory';
  private store = new Map<string, RgbaImage>();

  constructor(private codec?: Codec, private textDetector?: TextDetector) {
    if (textDetector) {
      this.detectText = async (frame: Frame) => this.textDetector!(this.pixelsOf(frame), frame);
    }
  }

  detectText?: (frame: Frame) => Promise<TextLine[]>;

  fromImage(img: RgbaImage, meta: Frame['meta'] = {}): Frame {
    const id = `mem-${++counter}`;
    this.store.set(id, img);
    return { id, width: img.width, height: img.height, meta };
  }

  pixelsOf(frame: Frame): RgbaImage {
    const img = this.store.get(frame.id);
    if (!img) throw new Error(`Unknown frame ${frame.id}`);
    return img;
  }

  async load(uri: string): Promise<Frame> {
    if (!this.codec) throw new Error('MemoryBackend has no codec');
    return this.fromImage(await this.codec.decode(uri), { sourceUri: uri });
  }

  async readPixels(frame: Frame, req: PixelRequest = {}): Promise<Pixels> {
    const img = this.pixelsOf(frame);
    return req.maxWidth ? shrinkWidth(img, req.maxWidth) : { image: img, scaleX: 1 };
  }

  async render(plan: CompositionPlan, inputs: Frame[]): Promise<Frame> {
    validatePlan(plan, inputs);
    return this.fromImage(renderPlan(plan, inputs.map((f) => this.pixelsOf(f))));
  }

  async encode(frame: Frame, format: ImageFormat, quality?: number): Promise<EncodedImage> {
    if (!this.codec) throw new Error('MemoryBackend has no codec');
    return { format, quality, bytes: await this.codec.encode(this.pixelsOf(frame), format, quality) };
  }

  release(frame: Frame): void {
    this.store.delete(frame.id);
  }
}
