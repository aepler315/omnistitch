/**
 * Device backend: Skia for decoding, pixel access, plan rendering and
 * encoding; the OmnistitchText native module (Apple Vision / ML Kit) for OCR.
 *
 * CPU raster surfaces are used on purpose: full-page screenshots are often
 * taller than the GPU's max texture size (8192/16384 px).
 */
import { AlphaType, ColorType, FilterMode, ImageFormat as SkFormat, MipmapMode, Skia, type SkImage } from '@shopify/react-native-skia';
import { File, FileMode, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import OmnistitchText from '../../modules/omnistitch-text';
import type { Backend, PixelRequest, Pixels } from '../engine/backends/backend';
import type { CompositionPlan, EncodedImage, Frame, ImageFormat, Rgba, TextLine } from '../engine/core/types';

const FORMATS: Record<ImageFormat, SkFormat> = { png: SkFormat.PNG, jpeg: SkFormat.JPEG, webp: SkFormat.WEBP };
const color = ([r, g, b, a]: Rgba) => Skia.Color(`rgba(${r}, ${g}, ${b}, ${a / 255})`);

/**
 * OCR reads the file itself and ignores EXIF rotation, which Skia applies. PNG
 * (every screenshot) has none in practice, so only PNGs are read directly.
 */
function isPng(uri: string): boolean {
  const handle = new File(uri).open(FileMode.ReadOnly);
  try {
    const b = handle.readBytesSync(4);
    return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  } finally {
    handle.close();
  }
}

let counter = 0;

export class DeviceBackend implements Backend {
  readonly name = 'skia';
  private images = new Map<string, SkImage>();

  private add(image: SkImage, meta: Frame['meta'] = {}): Frame {
    const id = `skia-${++counter}`;
    this.images.set(id, image);
    return { id, width: image.width(), height: image.height(), meta };
  }

  private imageOf(frame: Frame): SkImage {
    const img = this.images.get(frame.id);
    if (!img) throw new Error(`Unknown frame ${frame.id}`);
    return img;
  }

  async load(uri: string): Promise<Frame> {
    let image = Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(uri));
    if (!image) {
      // Skia can't read every format phones produce (HEIC photos on iOS); the system decoder can.
      const converted = await (await ImageManipulator.manipulate(uri).renderAsync()).saveAsync({ format: SaveFormat.PNG });
      image = Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(converted.uri));
      new File(converted.uri).delete();
    }
    if (!image) throw new Error(`Could not decode ${uri}`);
    return this.add(image, { sourceUri: uri });
  }

  async readPixels(frame: Frame, req: PixelRequest = {}): Promise<Pixels> {
    let image = this.imageOf(frame);
    let scaleX = 1;
    if (req.maxWidth && frame.width > req.maxWidth) {
      const w = req.maxWidth;
      const surface = Skia.Surface.Make(w, frame.height);
      if (!surface) throw new Error('Could not allocate analysis surface');
      surface
        .getCanvas()
        .drawImageRectOptions(
          image,
          Skia.XYWHRect(0, 0, frame.width, frame.height),
          Skia.XYWHRect(0, 0, w, frame.height),
          FilterMode.Linear,
          MipmapMode.Linear,
          null,
        );
      surface.flush();
      image = surface.makeImageSnapshot();
      scaleX = frame.width / w;
    }
    const width = image.width();
    const height = image.height();
    const data = image.readPixels(0, 0, { width, height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
    if (!data || data instanceof Float32Array) throw new Error('readPixels failed');
    return { image: { width, height, data }, scaleX };
  }

  async render(plan: CompositionPlan, inputs: Frame[]): Promise<Frame> {
    const surface = Skia.Surface.Make(plan.width, plan.height);
    if (!surface) throw new Error(`Could not allocate ${plan.width}x${plan.height} surface`);
    const canvas = surface.getCanvas();
    canvas.clear(color(plan.background));
    const paint = Skia.Paint();
    for (const f of plan.fills) {
      paint.setColor(color(f.color));
      canvas.drawRect(Skia.XYWHRect(f.rect.x, f.rect.y, f.rect.width, f.rect.height), paint);
    }
    for (const b of plan.blits) {
      const img = this.imageOf(inputs[b.input]);
      const scaled = b.src.width !== b.dst.width || b.src.height !== b.dst.height;
      canvas.drawImageRectOptions(
        img,
        Skia.XYWHRect(b.src.x, b.src.y, b.src.width, b.src.height),
        Skia.XYWHRect(b.dst.x, b.dst.y, b.dst.width, b.dst.height),
        scaled ? FilterMode.Linear : FilterMode.Nearest,
        scaled ? MipmapMode.Linear : MipmapMode.None,
        null,
      );
    }
    surface.flush();
    const snapshot = surface.makeImageSnapshot();
    return this.add(snapshot.makeNonTextureImage() ?? snapshot);
  }

  async encode(frame: Frame, format: ImageFormat, quality = 90): Promise<EncodedImage> {
    const bytes = this.imageOf(frame).encodeToBytes(FORMATS[format], format === 'png' ? 100 : quality);
    return { format, quality: format === 'png' ? undefined : quality, bytes };
  }

  get detectText(): ((frame: Frame) => Promise<TextLine[]>) | undefined {
    if (!OmnistitchText) return undefined;
    return async (frame: Frame) => {
      let uri = frame.meta.sourceUri;
      let temp: File | null = null;
      if (!uri || !isPng(uri)) {
        // OCR needs a file, and intermediate frames only exist in memory.
        temp = new File(Paths.cache, `omnistitch-ocr-${frame.id}.png`);
        await temp.write((await this.encode(frame, 'png')).bytes);
        uri = temp.uri;
      }
      try {
        const res = await OmnistitchText!.detectTextLines(uri, {});
        // Boxes refer to the decoded file; rescale if Skia decoded a different size.
        const sx = frame.width / res.width;
        const sy = frame.height / res.height;
        return res.lines.map((l) => ({
          box: { x: l.x * sx, y: l.y * sy, width: l.width * sx, height: l.height * sy },
          text: l.text,
          confidence: l.confidence,
        }));
      } finally {
        temp?.delete();
      }
    };
  }

  release(frame: Frame): void {
    this.images.get(frame.id)?.dispose?.();
    this.images.delete(frame.id);
  }
}
