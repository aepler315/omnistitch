import type { OutputImage, Progress } from './processImages';

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function describeOutput(o: OutputImage): string {
  return `${o.width} × ${o.height} · ${o.format.toUpperCase()} · ${formatBytes(o.bytes)}`;
}

export function describeProgress(p: Progress | null): string {
  if (!p) return 'Getting ready…';
  if (p.phase === 'load') return p.count > 1 ? `Opening image ${p.index + 1} of ${p.count}…` : 'Opening image…';
  if (p.phase === 'step') return `${p.name} (step ${p.index + 1} of ${p.count})…`;
  return 'Saving…';
}

export const mimeType = (o: Pick<OutputImage, 'format'>): string => `image/${o.format}`;
export const fileExtension = (o: Pick<OutputImage, 'format'>): string => (o.format === 'jpeg' ? 'jpg' : o.format);
