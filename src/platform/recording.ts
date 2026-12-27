/** Reading text from screen recordings with the OmnistitchText native module. */
import OmnistitchText from '../../modules/omnistitch-text';
import { readRecording, type ReadOptions } from '../recording/readRecording';
import type { RecordingText } from '../recording/assemble';

/** False on the web and in Expo Go, where there is no text recognition. */
export const canReadRecordings = !!OmnistitchText;

export async function readRecordingFile(uri: string, options: ReadOptions): Promise<RecordingText> {
  const native = OmnistitchText;
  if (!native) throw new Error('Reading text from recordings only works in the phone app.');
  const video = await native.openVideo(uri);
  try {
    return await readRecording(
      {
        durationMs: video.durationMs,
        async readAt(ms) {
          const { width, height, lines } = await native.detectVideoTextLines(video.id, ms);
          return { width, height, lines: lines.map(({ text, confidence, ...box }) => ({ box, text, confidence })) };
        },
      },
      options,
    );
  } finally {
    await native.closeVideo(video.id);
  }
}
