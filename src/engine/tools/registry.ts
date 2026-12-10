import { compress, fitLimits } from './compress';
import { fitProvider } from './provider';
import { collapseWhitespace, crop, resize, trim } from './size';
import { slice } from './slice';
import { squarify } from './squarify';
import { stitch } from './stitch';
import type { Tool } from './types';

/**
 * Tool registry. New tools only need to implement `Tool` and be registered
 * here (or at runtime with `registerTool`); presets, the pipeline runner and
 * the settings UI discover them through this registry.
 */
export class ToolRegistry {
  private tools = new Map<string, Tool>();

  register(tool: Tool<any>): this {
    if (this.tools.has(tool.id)) throw new Error(`Tool ${tool.id} already registered`);
    this.tools.set(tool.id, tool as Tool);
    return this;
  }

  get(id: string): Tool {
    const t = this.tools.get(id);
    if (!t) throw new Error(`Unknown tool "${id}"`);
    return t;
  }

  list(): Tool[] {
    return [...this.tools.values()];
  }
}

export const builtinTools: Tool<any>[] = [squarify, stitch, slice, collapseWhitespace, trim, resize, crop, compress, fitLimits, fitProvider];

export function createDefaultRegistry(): ToolRegistry {
  const r = new ToolRegistry();
  for (const t of builtinTools) r.register(t);
  return r;
}
