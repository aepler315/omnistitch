import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { MemoryBackend, type Codec, type Frame, type RgbaImage, type TextLine } from '../src/engine';

export const FIXTURES = path.join(__dirname, 'fixtures');
export const SCREENS = path.join(FIXTURES, 'screens');
export const OUT = process.env.OMNI_OUT ?? path.join(__dirname, '..', '.test-output');

export const sharpCodec: Codec = {
  async decode(uri) {
    const { data, info } = await sharp(uri).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { width: info.width, height: info.height, data: new Uint8Array(data.buffer, data.byteOffset, data.length) };
  },
  async encode(img, format, quality) {
    const s = sharp(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.length), { raw: { width: img.width, height: img.height, channels: 4 } });
    const buf = format === 'png' ? await s.png({ compressionLevel: 6 }).toBuffer() : format === 'webp' ? await s.webp({ quality }).toBuffer() : await s.flatten({ background: '#ffffff' }).jpeg({ quality, mozjpeg: true }).toBuffer();
    return new Uint8Array(buf);
  },
};

/** Ground-truth text fragments captured from the DOM when the sample was rendered. */
export function loadFragments(name: string): TextLine[] {
  return JSON.parse(fs.readFileSync(path.join(SCREENS, `${name}.lines.json`), 'utf8'));
}

/**
 * Mimic Apple Vision / ML Kit line output: merge fragments that sit on the
 * same visual line, shrink boxes to roughly the glyph area and add a little
 * jitter, so tests don't depend on perfect boxes.
 */
export function ocrLike(fragments: TextLine[], jitter = 2): TextLine[] {
  const sorted = [...fragments].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
  const lines: TextLine[] = [];
  for (const f of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.box.y - f.box.y) < f.box.height * 0.5 && f.box.x - (last.box.x + last.box.width) < f.box.height) {
      const x1 = Math.max(last.box.x + last.box.width, f.box.x + f.box.width);
      last.box.width = x1 - last.box.x;
    } else lines.push({ box: { ...f.box } });
  }
  let seed = 42;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  return lines.map((l) => {
    const inset = Math.round(l.box.height * 0.12);
    return { box: { x: l.box.x, y: l.box.y + inset + Math.round(rnd() * jitter), width: l.box.width, height: l.box.height - 2 * inset + Math.round(rnd() * jitter) } };
  });
}

/** Rows a cut must never land strictly inside: the inner 80% of each fragment (approximate glyph ink). */
export function violations(cuts: number[], fragments: TextLine[], offset = 0): { y: number; box: TextLine['box'] }[] {
  const bad: { y: number; box: TextLine['box'] }[] = [];
  for (const y of cuts) {
    for (const f of fragments) {
      const top = offset + f.box.y + f.box.height * 0.1;
      const bottom = offset + f.box.y + f.box.height * 0.9;
      if (y > top && y < bottom) bad.push({ y, box: f.box });
    }
  }
  return bad;
}

/** Backend whose OCR returns OCR-like boxes from the fixture's ground truth. */
export function fixtureBackend(fragmentsBySource: Record<string, TextLine[]>): MemoryBackend {
  return new MemoryBackend(sharpCodec, async (_img: RgbaImage, frame: Frame) => {
    const src = frame.meta.sourceUri;
    const frags = src ? fragmentsBySource[src] : undefined;
    return frags ? ocrLike(frags) : [];
  });
}

export async function save(backend: MemoryBackend, frame: Frame, name: string): Promise<string> {
  fs.mkdirSync(OUT, { recursive: true });
  const p = path.join(OUT, name);
  const enc = await backend.encode(frame, 'png');
  fs.writeFileSync(p, enc.bytes);
  return p;
}
