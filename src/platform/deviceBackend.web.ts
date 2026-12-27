/** Web backend: canvas for pixels, rendering and encoding. No text recognition on web. */
import type { Backend, PixelRequest, Pixels } from '../engine/backends/backend';
import type { CompositionPlan, EncodedImage, Frame, ImageFormat, Rgba } from '../engine/core/types';

const css = ([r, g, b, a]: Rgba) => `rgba(${r}, ${g}, ${b}, ${a / 255})`;

function makeCanvas(width: number, height: number, forReading = false): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: forReading });
  if (!ctx) throw new Error(`This browser can’t handle a ${width} × ${height} image.`);
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

let counter = 0;

export class DeviceBackend implements Backend {
  readonly name = 'canvas';
  private images = new Map<string, HTMLCanvasElement>();

  private add(canvas: HTMLCanvasElement, meta: Frame['meta'] = {}): Frame {
    const id = `canvas-${++counter}`;
    this.images.set(id, canvas);
    return { id, width: canvas.width, height: canvas.height, meta };
  }

  private imageOf(frame: Frame): HTMLCanvasElement {
    const img = this.images.get(frame.id);
    if (!img) throw new Error(`Unknown frame ${frame.id}`);
    return img;
  }

  async load(uri: string): Promise<Frame> {
    const blob = await (await fetch(uri)).blob();
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(blob);
    } catch {
      throw new Error('This browser can’t open one of the images. Try a PNG, JPEG or WebP.');
    }
    const { canvas, ctx } = makeCanvas(bitmap.width, bitmap.height);
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return this.add(canvas, { sourceUri: uri });
  }

  async readPixels(frame: Frame, req: PixelRequest = {}): Promise<Pixels> {
    const width = req.maxWidth ? Math.min(frame.width, req.maxWidth) : frame.width;
    const { ctx } = makeCanvas(width, frame.height, true);
    ctx.drawImage(this.imageOf(frame), 0, 0, width, frame.height);
    const { data } = ctx.getImageData(0, 0, width, frame.height);
    return { image: { width, height: frame.height, data }, scaleX: frame.width / width };
  }

  async render(plan: CompositionPlan, inputs: Frame[]): Promise<Frame> {
    const { canvas, ctx } = makeCanvas(plan.width, plan.height);
    ctx.fillStyle = css(plan.background);
    ctx.fillRect(0, 0, plan.width, plan.height);
    for (const f of plan.fills) {
      ctx.fillStyle = css(f.color);
      ctx.fillRect(f.rect.x, f.rect.y, f.rect.width, f.rect.height);
    }
    for (const { input, src, dst } of plan.blits) {
      ctx.imageSmoothingEnabled = src.width !== dst.width || src.height !== dst.height;
      ctx.drawImage(this.imageOf(inputs[input]), src.x, src.y, src.width, src.height, dst.x, dst.y, dst.width, dst.height);
    }
    return this.add(canvas);
  }

  async encode(frame: Frame, format: ImageFormat, quality = 90): Promise<EncodedImage> {
    const type = `image/${format}`;
    const blob = await new Promise<Blob | null>((resolve) => this.imageOf(frame).toBlob(resolve, type, quality / 100));
    if (!blob) throw new Error(`This browser can’t save a ${frame.width} × ${frame.height} image.`);
    // Browsers silently fall back to PNG for formats they can't write (WebP in Safari).
    if (blob.type !== type) throw new Error(`This browser can’t write ${format.toUpperCase()} images. Pick PNG or JPEG in the preset.`);
    return { format, quality: format === 'png' ? undefined : quality, bytes: new Uint8Array(await blob.arrayBuffer()) };
  }

  release(frame: Frame): void {
    const canvas = this.images.get(frame.id);
    if (canvas) canvas.width = canvas.height = 0; // Frees the pixels right away in Safari.
    this.images.delete(frame.id);
  }
}
