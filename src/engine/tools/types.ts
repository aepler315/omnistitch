import type { Backend } from '../backends/backend';
import type { Frame } from '../core/types';
import type { ProviderResolver } from '../providers';

/** 'provider' holds a provider id, or 'default' for the user's default provider. */
export type ParamType = 'number' | 'integer' | 'boolean' | 'enum' | 'color' | 'string' | 'provider';

/** Describes a tool parameter so the settings UI can render an editor for it. */
export interface ParamSpec {
  key: string;
  label: string;
  type: ParamType;
  default: unknown;
  description?: string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: { value: string; label: string }[];
}

export type ToolCategory = 'smart' | 'layout' | 'size' | 'output';

export interface ToolResult {
  frames: Frame[];
  /** Machine-readable summary (cut positions, chosen layout, sizes…) for previews and tests. */
  report?: Record<string, unknown>;
}

export interface ToolContext {
  backend: Backend;
  /** Use on-device OCR to protect text when cutting (default true). */
  useText: boolean;
  /** Width pixels are downscaled to for analysis (rows stay exact). */
  analysisWidth: number;
  log?: (msg: string) => void;
  /** Looks up provider profiles by id ('default' = the user's default). Needed by fitProvider. */
  providers?: ProviderResolver;
}

export interface Tool<P extends Record<string, unknown> = Record<string, any>> {
  id: string;
  name: string;
  description: string;
  category: ToolCategory;
  /** 'each': runs once per input frame. 'all': receives every frame at once. */
  arity: 'each' | 'all';
  params: ParamSpec[];
  run(inputs: Frame[], params: P, ctx: ToolContext): Promise<ToolResult>;
}

export function defineTool<P extends Record<string, unknown>>(tool: Tool<P>): Tool<P> {
  return tool;
}

/** Merge user params over defaults, coerce and clamp to the spec. */
export function resolveParams<P extends Record<string, unknown>>(tool: Tool<P>, input: Record<string, unknown> = {}): P {
  const out: Record<string, unknown> = {};
  for (const spec of tool.params) {
    let v = input[spec.key] ?? spec.default;
    switch (spec.type) {
      case 'number':
      case 'integer': {
        let n = typeof v === 'string' ? parseFloat(v) : Number(v);
        if (!Number.isFinite(n)) n = Number(spec.default);
        if (spec.type === 'integer') n = Math.round(n);
        if (spec.min !== undefined) n = Math.max(spec.min, n);
        if (spec.max !== undefined) n = Math.min(spec.max, n);
        v = n;
        break;
      }
      case 'boolean':
        v = v === true || v === 'true' || v === 1;
        break;
      case 'enum':
        if (!spec.options?.some((o) => o.value === v)) v = spec.default;
        break;
      case 'provider':
        v = typeof v === 'string' && v.trim() ? v.trim() : String(spec.default);
        break;
      default:
        v = String(v);
    }
    out[spec.key] = v;
  }
  for (const k of Object.keys(input)) {
    if (!tool.params.some((s) => s.key === k)) throw new Error(`Unknown parameter "${k}" for tool ${tool.id}`);
  }
  return out as P;
}
