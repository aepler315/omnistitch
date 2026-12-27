/**
 * Runs a preset over image files and writes the results out: load, pipeline,
 * encode, store. Platform-free, so it is tested in Node with MemoryBackend.
 */
import type { Backend } from '../engine/backends/backend';
import type { EncodedImage, Frame, ImageFormat } from '../engine/core/types';
import { PipelineAborted, runPipeline, type Preset, type RunOptions } from '../engine/pipeline';

export interface OutputImage {
  uri: string;
  width: number;
  height: number;
  bytes: number;
  format: ImageFormat;
  /** Things worth telling the user, e.g. "Stitched 12 images into 5". */
  notes: string[];
}

export type Progress = { phase: 'load'; index: number; count: number } | { phase: 'step'; index: number; count: number; name: string } | { phase: 'save' };

export interface ProcessOptions extends Omit<RunOptions, 'onStep'> {
  /** Stores one encoded result and returns a uri that can be shown and shared. */
  save(image: EncodedImage, index: number, count: number): Promise<string>;
  onProgress?: (p: Progress) => void | Promise<void>;
}

export async function processImages(uris: string[], preset: Preset, o: ProcessOptions): Promise<OutputImage[]> {
  const { save, onProgress, ...run } = o;
  const backend: Backend = o.backend;
  const live = new Map<string, Frame>();
  const checkAborted = () => {
    if (o.signal?.aborted) throw new PipelineAborted();
  };
  try {
    const inputs: Frame[] = [];
    for (const [index, uri] of uris.entries()) {
      await onProgress?.({ phase: 'load', index, count: uris.length });
      checkAborted();
      const f = await backend.load(uri);
      live.set(f.id, f);
      inputs.push(f);
    }
    const { frames } = await runPipeline(preset.steps, inputs, {
      ...run,
      onStep: ({ index, count, tool }) => onProgress?.({ phase: 'step', index, count, name: tool.name }),
    });
    for (const f of frames) live.set(f.id, f);
    await onProgress?.({ phase: 'save' });
    const out: OutputImage[] = [];
    for (const [i, f] of frames.entries()) {
      checkAborted();
      // Presets without an output step end in raw pixels: PNG keeps them lossless.
      const encoded = f.meta.encoded ?? (await backend.encode(f, 'png'));
      const uri = await save(encoded, i, frames.length);
      out.push({ uri, width: f.width, height: f.height, bytes: encoded.bytes.length, format: encoded.format, notes: f.meta.notes ?? [] });
    }
    return out;
  } finally {
    for (const f of live.values()) backend.release?.(f);
  }
}
