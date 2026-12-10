// Re-export the native module. On web, it will be resolved to OmnistitchTextModule.web.ts
// and on native platforms to OmnistitchTextModule.ts
export { default } from './src/OmnistitchTextModule';
export * from './src/OmnistitchText.types';
