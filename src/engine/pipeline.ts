/**
 * Presets are ordered lists of tool steps. The runner feeds the frames
 * produced by one step into the next. 'each' tools run per frame.
 */
import type { Backend } from './backends/backend';
import type { Frame } from './core/types';
import type { ProviderResolver } from './providers';
import { createDefaultRegistry, type ToolRegistry } from './tools/registry';
import { resolveParams, type ToolContext } from './tools/types';

export interface PipelineStep {
  tool: string;
  params?: Record<string, unknown>;
  enabled?: boolean;
}

export interface Preset {
  id: string;
  name: string;
  steps: PipelineStep[];
}

export interface StepReport {
  tool: string;
  ms: number;
  reports: Record<string, unknown>[];
}

export interface RunOptions {
  backend: Backend;
  registry?: ToolRegistry;
  useText?: boolean;
  analysisWidth?: number;
  log?: (msg: string) => void;
  providers?: ProviderResolver;
}

export async function runPipeline(steps: PipelineStep[], inputs: Frame[], o: RunOptions): Promise<{ frames: Frame[]; steps: StepReport[] }> {
  const registry = o.registry ?? createDefaultRegistry();
  const ctx: ToolContext = { backend: o.backend, useText: o.useText ?? true, analysisWidth: o.analysisWidth ?? 720, log: o.log, providers: o.providers };
  let frames = inputs;
  const reports: StepReport[] = [];
  // Caller-owned inputs are never released; intermediates the pipeline made are,
  // as soon as no later step can see them.
  const callerOwned = new Set(inputs.map((f) => f.id));
  const releaseDropped = (prev: Frame[], next: Frame[]) => {
    if (!o.backend.release) return;
    const kept = new Set(next.map((f) => f.id));
    for (const f of prev) if (!callerOwned.has(f.id) && !kept.has(f.id)) o.backend.release(f);
  };
  for (const step of steps) {
    if (step.enabled === false) continue;
    const tool = registry.get(step.tool);
    const params = resolveParams(tool, step.params);
    const t0 = Date.now();
    const stepReports: Record<string, unknown>[] = [];
    if (tool.arity === 'all') {
      const r = await tool.run(frames, params, ctx);
      releaseDropped(frames, r.frames);
      frames = r.frames;
      if (r.report) stepReports.push(r.report);
    } else {
      const next: Frame[] = [];
      for (const f of frames) {
        const r = await tool.run([f], params, ctx);
        next.push(...r.frames);
        if (r.report) stepReports.push(r.report);
      }
      releaseDropped(frames, next);
      frames = next;
    }
    reports.push({ tool: tool.id, ms: Date.now() - t0, reports: stepReports });
  }
  return { frames, steps: reports };
}

/** Built-in presets. Step 2 lets users edit these and add their own. */
export const defaultPresets: Preset[] = [
  {
    id: 'square-screenshot',
    name: 'Make square',
    steps: [{ tool: 'collapseWhitespace' }, { tool: 'squarify' }, { tool: 'resize', params: { maxLongSide: 2048 } }, { tool: 'compress', params: { format: 'png' } }],
  },
  {
    id: 'stitch-photos',
    name: 'Stitch photos',
    steps: [{ tool: 'stitch' }, { tool: 'resize', params: { maxLongSide: 2048 } }, { tool: 'compress', params: { format: 'jpeg', quality: 88 } }],
  },
  {
    id: 'slice-pages',
    name: 'Slice into pages',
    steps: [{ tool: 'slice', params: { mode: 'maxAspect', maxAspect: 1.5 } }, { tool: 'compress', params: { format: 'png' } }],
  },
];
