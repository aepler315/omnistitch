export interface DetectTextOptions {
  /** Max tile height as a multiple of image width (default 1.5). */
  maxTileAspect?: number;
  /** Overlap between tiles as a fraction of tile height (default 0.15). */
  overlap?: number;
  /** iOS only: 'accurate' (default) or 'fast'. */
  level?: 'accurate' | 'fast';
  /** iOS only: recognition languages, e.g. ['en-US']. */
  languages?: string[];
}

export interface NativeTextLine {
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  confidence: number;
}

export interface DetectTextResult {
  /** Pixel size of the decoded image the boxes refer to. */
  width: number;
  height: number;
  lines: NativeTextLine[];
}

export interface OpenVideo {
  /** Pass to detectVideoTextLines and closeVideo. */
  id: number;
  durationMs: number;
}
