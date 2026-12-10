import type { CompositionPlan, Rect } from './types';

export function transposeRect(r: Rect): Rect {
  return { x: r.y, y: r.x, width: r.height, height: r.width };
}

/**
 * Swap x/y of an entire plan. Layout code is written for vertical strips
 * (tall screenshots); wide images are handled by planning on the transposed
 * problem and transposing the plan back.
 */
export function transposePlan(plan: CompositionPlan): CompositionPlan {
  return {
    width: plan.height,
    height: plan.width,
    background: plan.background,
    fills: plan.fills.map((f) => ({ ...f, rect: transposeRect(f.rect) })),
    blits: plan.blits.map((b) => ({ input: b.input, src: transposeRect(b.src), dst: transposeRect(b.dst) })),
  };
}

export function emptyPlan(width: number, height: number, background: CompositionPlan['background']): CompositionPlan {
  return { width, height, background, fills: [], blits: [] };
}

/** Sanity checks used by backends and tests. Throws on invalid plans. */
export function validatePlan(plan: CompositionPlan, inputSizes: { width: number; height: number }[]): void {
  const int = (n: number) => Number.isInteger(n);
  if (!int(plan.width) || !int(plan.height) || plan.width <= 0 || plan.height <= 0) {
    throw new Error(`Invalid plan size ${plan.width}x${plan.height}`);
  }
  for (const b of plan.blits) {
    const inp = inputSizes[b.input];
    if (!inp) throw new Error(`Blit references missing input ${b.input}`);
    const { src, dst } = b;
    if (src.x < 0 || src.y < 0 || src.x + src.width > inp.width + 1e-6 || src.y + src.height > inp.height + 1e-6) {
      throw new Error(`Blit src ${JSON.stringify(src)} outside input ${inp.width}x${inp.height}`);
    }
    if (dst.x < 0 || dst.y < 0 || dst.x + dst.width > plan.width + 1e-6 || dst.y + dst.height > plan.height + 1e-6) {
      throw new Error(`Blit dst ${JSON.stringify(dst)} outside output ${plan.width}x${plan.height}`);
    }
  }
}
