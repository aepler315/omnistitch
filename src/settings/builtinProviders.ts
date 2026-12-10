/**
 * Built-in provider profiles. Limits come from each provider's docs (checked
 * December 2026); users can edit them or restore these values.
 */
import { MB, type ProviderLimits, type ProviderProfile } from '../engine/providers';

export const LIMITS_CHECKED = '2026-12';

export const builtinProviders: ProviderProfile[] = [
  {
    id: 'claude-api',
    name: 'Claude API',
    notes: 'Claude 4.7 and later see up to 2576 px. 10 MB per image, 600 per request; over 20 images each must be 3000 px or less.',
    source: 'https://platform.claude.com/docs/en/build-with-claude/vision',
    builtin: true,
    limits: {
      maxWidth: 8000,
      maxHeight: 8000,
      maxBytes: 10 * MB,
      bytesAreBase64: true,
      maxTotalBytes: 128 * MB,
      maxImages: 600,
      manyImagesThreshold: 20,
      manyImagesMaxSide: 3000,
      recommendedLongSide: 2576,
      // 4,784 visual tokens of 28 x 28 px.
      recommendedMegapixels: 3.75,
      formats: ['png', 'jpeg', 'webp'],
    },
  },
  {
    id: 'claude-app',
    name: 'Claude app',
    notes: 'claude.ai and the Claude apps: 20 images per message, 10 MB each.',
    source: 'https://platform.claude.com/docs/en/build-with-claude/vision',
    builtin: true,
    limits: {
      maxWidth: 8000,
      maxHeight: 8000,
      maxBytes: 10 * MB,
      maxImages: 20,
      recommendedLongSide: 2576,
      recommendedMegapixels: 3.75,
      formats: ['png', 'jpeg', 'webp'],
    },
  },
  {
    id: 'openai-api',
    name: 'OpenAI API',
    notes: 'High detail sees up to 2048 px. 1,500 images and 512 MB per request.',
    source: 'https://developers.openai.com/api/docs/guides/images-vision',
    builtin: true,
    limits: {
      maxLongSide: 65535,
      maxTotalBytes: 512 * MB,
      bytesAreBase64: true,
      maxImages: 1500,
      recommendedLongSide: 2048,
      formats: ['png', 'jpeg', 'webp'],
    },
  },
  {
    id: 'gemini-api',
    name: 'Gemini API',
    notes: 'Inline requests are 20 MB in total, including the prompt. Images are read in 768 px tiles.',
    source: 'https://ai.google.dev/gemini-api/docs/image-understanding',
    builtin: true,
    limits: {
      maxTotalBytes: 20 * MB,
      bytesAreBase64: true,
      maxImages: 3600,
      formats: ['png', 'jpeg', 'webp'],
    },
  },
  {
    id: 'claude-bedrock',
    name: 'Claude on Amazon Bedrock',
    notes: 'Base64 only, 5 MB per image.',
    source: 'https://platform.claude.com/docs/en/build-with-claude/vision',
    builtin: true,
    limits: {
      maxWidth: 8000,
      maxHeight: 8000,
      maxBytes: 5 * MB,
      bytesAreBase64: true,
      maxImages: 600,
      manyImagesThreshold: 20,
      manyImagesMaxSide: 3000,
      recommendedLongSide: 2576,
      recommendedMegapixels: 3.75,
      formats: ['png', 'jpeg', 'webp'],
    },
  },
];

export const DEFAULT_PROVIDER_ID = 'claude-app';

/** Fields the provider editor shows, in order. `scale` converts stored values to the unit shown. */
export interface LimitField {
  key: Exclude<keyof ProviderLimits, 'formats' | 'bytesAreBase64'>;
  label: string;
  unit?: string;
  scale?: number;
  decimals?: boolean;
  help?: string;
  group: 'hard' | 'soft' | 'advanced';
}

export const limitFields: LimitField[] = [
  { key: 'maxImages', label: 'Max images', group: 'hard', help: 'Per request or message.' },
  { key: 'maxBytes', label: 'Max file size', unit: 'MB', scale: MB, decimals: true, group: 'hard', help: 'Per image.' },
  { key: 'maxTotalBytes', label: 'Max total size', unit: 'MB', scale: MB, decimals: true, group: 'hard', help: 'All images in one request.' },
  { key: 'maxLongSide', label: 'Max long side', unit: 'px', group: 'hard' },
  { key: 'maxWidth', label: 'Max width', unit: 'px', group: 'hard' },
  { key: 'maxHeight', label: 'Max height', unit: 'px', group: 'hard' },
  { key: 'maxMegapixels', label: 'Max megapixels', unit: 'MP', decimals: true, group: 'hard' },
  { key: 'recommendedLongSide', label: 'Long side the model sees', unit: 'px', group: 'soft', help: 'Bigger images are shrunk by the provider.' },
  { key: 'recommendedMegapixels', label: 'Megapixels the model sees', unit: 'MP', decimals: true, group: 'soft' },
  { key: 'manyImagesThreshold', label: 'Stricter limit above', unit: 'images', group: 'advanced' },
  { key: 'manyImagesMaxSide', label: 'Then max long side', unit: 'px', group: 'advanced' },
];
