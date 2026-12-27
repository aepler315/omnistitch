import { NativeModule, requireOptionalNativeModule } from 'expo';

import type { DetectTextOptions, DetectTextResult, OpenVideo } from './OmnistitchText.types';

declare class OmnistitchTextModule extends NativeModule<{}> {
  detectTextLines(uri: string, options: DetectTextOptions): Promise<DetectTextResult>;
  openVideo(uri: string): Promise<OpenVideo>;
  detectVideoTextLines(id: number, timeMs: number): Promise<DetectTextResult>;
  closeVideo(id: number): Promise<void>;
}

/** null in Expo Go or when the native module isn't built in; the engine then uses pixel analysis only. */
export default requireOptionalNativeModule<OmnistitchTextModule>('OmnistitchText');
