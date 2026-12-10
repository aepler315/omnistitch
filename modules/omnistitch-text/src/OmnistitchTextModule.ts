import { NativeModule, requireOptionalNativeModule } from 'expo';

import type { DetectTextOptions, DetectTextResult } from './OmnistitchText.types';

declare class OmnistitchTextModule extends NativeModule<{}> {
  detectTextLines(uri: string, options: DetectTextOptions): Promise<DetectTextResult>;
}

/** null in Expo Go or when the native module isn't built in; the engine then uses pixel analysis only. */
export default requireOptionalNativeModule<OmnistitchTextModule>('OmnistitchText');
