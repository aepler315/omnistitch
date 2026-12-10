/**
 * Saved presets: named chains of tools. The share flow runs the preset picked
 * as the share preset; users can edit built-ins (and restore them) or add their own.
 */
import type { PipelineStep, Preset } from '../engine/pipeline';
import type { ProviderProfile } from '../engine/providers';
import { parseColor } from '../engine/core/color';
import { acceptedFormats } from '../engine/providers';
import { resolveParams } from '../engine/tools/types';
import type { ToolRegistry } from '../engine/tools/registry';

export interface SavedPreset extends Preset {
  description?: string;
  builtin?: boolean;
}

export const SHARE_PRESET_ID = 'share-default';

export const builtinPresets: SavedPreset[] = [
  {
    id: SHARE_PRESET_ID,
    name: 'Square for my LLM',
    description: 'Shrinks empty space, packs tall screenshots near square, then fits your default provider.',
    builtin: true,
    steps: [{ tool: 'collapseWhitespace' }, { tool: 'squarify' }, { tool: 'fitProvider', params: { provider: 'default' } }],
  },
  {
    id: 'stitch-for-llm',
    name: 'Stitch for my LLM',
    description: 'Combines photos into one near-square image that fits your default provider.',
    builtin: true,
    steps: [{ tool: 'stitch' }, { tool: 'fitProvider', params: { provider: 'default' } }],
  },
  {
    id: 'slice-for-llm',
    name: 'Slice for my LLM',
    description: 'Splits long screenshots into pages between lines of text, each fitting your default provider.',
    builtin: true,
    steps: [{ tool: 'slice', params: { mode: 'maxAspect', maxAspect: 1.5 } }, { tool: 'fitProvider', params: { provider: 'default' } }],
  },
  {
    id: 'square-screenshot',
    name: 'Make square (PNG)',
    description: 'Square layout as a 2048 px PNG, for saving or sharing anywhere.',
    builtin: true,
    steps: [{ tool: 'collapseWhitespace' }, { tool: 'squarify' }, { tool: 'resize', params: { maxLongSide: 2048 } }, { tool: 'compress', params: { format: 'png' } }],
  },
];

export interface PresetIssue {
  level: 'error' | 'warning';
  step?: number;
  message: string;
}

/** Problems that would make a preset fail or behave unexpectedly, for the editor. */
export function validatePreset(
  preset: Preset,
  registry: ToolRegistry,
  resolveProvider: (id: string) => ProviderProfile | undefined,
): PresetIssue[] {
  const issues: PresetIssue[] = [];
  if (!preset.name.trim()) issues.push({ level: 'error', message: 'Give the preset a name.' });
  const enabled = preset.steps.map((s, i) => ({ s, i })).filter(({ s }) => s.enabled !== false);
  if (enabled.length === 0) issues.push({ level: 'error', message: 'Add at least one step.' });
  const outputTools = new Set(['compress', 'fitLimits', 'fitProvider']);
  enabled.forEach(({ s, i }, k) => {
    let tool;
    try {
      tool = registry.get(s.tool);
    } catch {
      issues.push({ level: 'error', step: i, message: `Unknown tool "${s.tool}".` });
      return;
    }
    let params: Record<string, unknown>;
    try {
      params = resolveParams(tool, s.params);
    } catch (e) {
      issues.push({ level: 'error', step: i, message: (e as Error).message });
      return;
    }
    for (const spec of tool.params) {
      if (spec.type === 'color') {
        const v = String(params[spec.key]);
        if (v === 'auto' && spec.default === 'auto') continue;
        try {
          parseColor(v);
        } catch {
          issues.push({ level: 'error', step: i, message: `${tool.name}: “${v}” is not a colour. Use a hex code like #FFFFFF${spec.default === 'auto' ? ' or auto' : ''}.` });
        }
        continue;
      }
      if (spec.type !== 'provider') continue;
      const p = resolveProvider(String(params[spec.key]));
      if (!p) {
        issues.push({ level: 'error', step: i, message: `${tool.name}: the provider no longer exists.` });
        continue;
      }
      const f = params.format;
      if (typeof f === 'string' && f !== 'auto' && !acceptedFormats(p.limits).includes(f as never)) {
        issues.push({ level: 'warning', step: i, message: `${p.name} does not accept ${f.toUpperCase()}; Auto will be used.` });
      }
    }
    if (outputTools.has(s.tool) && k < enabled.length - 1) {
      issues.push({ level: 'warning', step: i, message: `${tool.name} works best as the last step; later steps re-encode the image.` });
    }
  });
  return issues;
}

/** A fresh, unique-looking id. */
export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Step with every parameter filled in from the tool's defaults, for the editor. */
export function defaultStep(registry: ToolRegistry, toolId: string): PipelineStep {
  const tool = registry.get(toolId);
  const params: Record<string, unknown> = {};
  for (const p of tool.params) params[p.key] = p.default;
  return { tool: toolId, params };
}
