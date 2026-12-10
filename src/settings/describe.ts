import { MB, type ProviderProfile } from '../engine/providers';

/** One-line summary of the limits that matter most. */
export function limitSummary(p: ProviderProfile): string {
  const l = p.limits;
  const parts: string[] = [];
  const side = l.recommendedLongSide ?? l.maxLongSide ?? (l.maxWidth && l.maxHeight ? Math.max(l.maxWidth, l.maxHeight) : undefined);
  if (side) parts.push(`${side} px`);
  if (l.maxBytes) parts.push(`${+(l.maxBytes / MB).toFixed(1)} MB each`);
  else if (l.maxTotalBytes) parts.push(`${+(l.maxTotalBytes / MB).toFixed(1)} MB total`);
  if (l.maxImages) parts.push(`${l.maxImages} images`);
  return parts.join(' · ') || 'No limits';
}
