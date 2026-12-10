/**
 * Pure TypeScript raster operations. Used by the in-memory backend (tests,
 * Node scripts, and as a device fallback). On device, Skia executes plans
 * natively instead, so nothing here is on the hot path there.
 */
import type { CompositionPlan, Rect, Rgba, RgbaImage } from './types';

export function createImage(width: number, height: number, fill: Rgba = [0, 0, 0, 0]): RgbaImage {
  const data = new Uint8Array(width * height * 4);
  if (fill[0] || fill[1] || fill[2] || fill[3]) {
    for (let i = 0; i < data.length; i += 4) {
      data[i] = fill[0];
      data[i + 1] = fill[1];
      data[i + 2] = fill[2];
      data[i + 3] = fill[3];
    }
  }
  return { width, height, data };
}

export function fillRect(img: RgbaImage, r: Rect, c: Rgba): void {
  const x0 = Math.max(0, Math.round(r.x));
  const y0 = Math.max(0, Math.round(r.y));
  const x1 = Math.min(img.width, Math.round(r.x + r.width));
  const y1 = Math.min(img.height, Math.round(r.y + r.height));
  for (let y = y0; y < y1; y++) {
    let o = (y * img.width + x0) * 4;
    for (let x = x0; x < x1; x++, o += 4) {
      img.data[o] = c[0];
      img.data[o + 1] = c[1];
      img.data[o + 2] = c[2];
      img.data[o + 3] = c[3];
    }
  }
}

export function cropImage(img: RgbaImage, r: Rect): RgbaImage {
  const x0 = Math.round(r.x);
  const y0 = Math.round(r.y);
  const w = Math.round(r.width);
  const h = Math.round(r.height);
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const s = ((y0 + y) * img.width + x0) * 4;
    out.set(img.data.subarray(s, s + w * 4), y * w * 4);
  }
  return { width: w, height: h, data: out };
}

export function transposeImage(img: RgbaImage): RgbaImage {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4;
      const d = (x * h + y) * 4;
      out[d] = data[s];
      out[d + 1] = data[s + 1];
      out[d + 2] = data[s + 2];
      out[d + 3] = data[s + 3];
    }
  }
  return { width: h, height: w, data: out };
}

/**
 * Draw `src` region of `img` into `dst` region of `out` with scaling.
 * Downscaling uses area averaging (keeps thin text legible); upscaling uses
 * bilinear interpolation. Blending is source-over.
 */
export function drawScaled(out: RgbaImage, img: RgbaImage, src: Rect, dst: Rect): void {
  const dx0 = Math.round(dst.x);
  const dy0 = Math.round(dst.y);
  const dw = Math.round(dst.x + dst.width) - dx0;
  const dh = Math.round(dst.y + dst.height) - dy0;
  if (dw <= 0 || dh <= 0) return;
  const sx = src.width / dw;
  const sy = src.height / dh;
  const exact = Math.abs(sx - 1) < 1e-9 && Math.abs(sy - 1) < 1e-9 && Number.isInteger(src.x) && Number.isInteger(src.y);
  const acc = [0, 0, 0, 0];
  for (let y = 0; y < dh; y++) {
    const oy = dy0 + y;
    if (oy < 0 || oy >= out.height) continue;
    for (let x = 0; x < dw; x++) {
      const ox = dx0 + x;
      if (ox < 0 || ox >= out.width) continue;
      if (exact) {
        const s = ((src.y + y) * img.width + (src.x + x)) * 4;
        blend(out, (oy * out.width + ox) * 4, img.data[s], img.data[s + 1], img.data[s + 2], img.data[s + 3]);
        continue;
      }
      if (sx >= 1 || sy >= 1) {
        // Area average over the source footprint of this output pixel.
        const fx0 = src.x + x * sx;
        const fy0 = src.y + y * sy;
        const fx1 = fx0 + Math.max(sx, 1);
        const fy1 = fy0 + Math.max(sy, 1);
        acc[0] = acc[1] = acc[2] = acc[3] = 0;
        let wsum = 0;
        for (let yy = Math.floor(fy0); yy < Math.ceil(fy1); yy++) {
          if (yy < 0 || yy >= img.height) continue;
          const wy = Math.min(fy1, yy + 1) - Math.max(fy0, yy);
          if (wy <= 0) continue;
          for (let xx = Math.floor(fx0); xx < Math.ceil(fx1); xx++) {
            if (xx < 0 || xx >= img.width) continue;
            const wx = Math.min(fx1, xx + 1) - Math.max(fx0, xx);
            if (wx <= 0) continue;
            const w = wx * wy;
            const s = (yy * img.width + xx) * 4;
            const a = img.data[s + 3] * w;
            acc[0] += img.data[s] * a;
            acc[1] += img.data[s + 1] * a;
            acc[2] += img.data[s + 2] * a;
            acc[3] += a;
            wsum += w;
          }
        }
        if (wsum === 0 || acc[3] === 0) continue;
        blend(out, (oy * out.width + ox) * 4, acc[0] / acc[3], acc[1] / acc[3], acc[2] / acc[3], acc[3] / wsum);
      } else {
        const fx = Math.min(img.width - 1, Math.max(0, src.x + (x + 0.5) * sx - 0.5));
        const fy = Math.min(img.height - 1, Math.max(0, src.y + (y + 0.5) * sy - 0.5));
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const x1 = Math.min(img.width - 1, x0 + 1);
        const y1 = Math.min(img.height - 1, y0 + 1);
        const tx = fx - x0;
        const ty = fy - y0;
        const px = (xx: number, yy: number, c: number) => img.data[(yy * img.width + xx) * 4 + c];
        const lerp = (c: number) =>
          (px(x0, y0, c) * (1 - tx) + px(x1, y0, c) * tx) * (1 - ty) + (px(x0, y1, c) * (1 - tx) + px(x1, y1, c) * tx) * ty;
        blend(out, (oy * out.width + ox) * 4, lerp(0), lerp(1), lerp(2), lerp(3));
      }
    }
  }
}

function blend(out: RgbaImage, o: number, r: number, g: number, b: number, a: number): void {
  if (a >= 255) {
    out.data[o] = r;
    out.data[o + 1] = g;
    out.data[o + 2] = b;
    out.data[o + 3] = 255;
    return;
  }
  if (a <= 0) return;
  const fa = a / 255;
  const da = out.data[o + 3] / 255;
  const oa = fa + da * (1 - fa);
  out.data[o] = (r * fa + out.data[o] * da * (1 - fa)) / oa;
  out.data[o + 1] = (g * fa + out.data[o + 1] * da * (1 - fa)) / oa;
  out.data[o + 2] = (b * fa + out.data[o + 2] * da * (1 - fa)) / oa;
  out.data[o + 3] = oa * 255;
}

/** Execute a composition plan in memory. */
export function renderPlan(plan: CompositionPlan, inputs: RgbaImage[]): RgbaImage {
  const out = createImage(plan.width, plan.height, plan.background);
  for (const f of plan.fills) fillRect(out, f.rect, f.color);
  for (const b of plan.blits) drawScaled(out, inputs[b.input], b.src, b.dst);
  return out;
}

/** Horizontal-only downscale for analysis (keeps rows exact). */
export function shrinkWidth(img: RgbaImage, maxWidth: number): { image: RgbaImage; scaleX: number } {
  if (img.width <= maxWidth) return { image: img, scaleX: 1 };
  const w = maxWidth;
  const out = createImage(w, img.height);
  drawScaled(out, img, { x: 0, y: 0, width: img.width, height: img.height }, { x: 0, y: 0, width: w, height: img.height });
  return { image: out, scaleX: img.width / w };
}
