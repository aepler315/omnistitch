import * as Clipboard from 'expo-clipboard';
import { useKeepAwake } from 'expo-keep-awake';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Share, Text, View } from 'react-native';
import { readRecordingFile } from '../platform/recording';
import type { RecordingText } from '../recording/assemble';
import { Button, Notice, Row, Section, Toggle } from './components';
import { makeStyles, useTheme } from './theme';

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Reads a screen recording and offers its text. Remount (new key) to start again. */
export function RecordingResult({ uri, onRetry, notify }: { uri: string; onRetry: () => void; notify: (text: string) => void }) {
  const s = useStyles();
  const [done, setDone] = useState(0);
  const [result, setResult] = useState<RecordingText | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const signal = { aborted: false };
    readRecordingFile(uri, { signal, onProgress: (p) => void (!signal.aborted && setDone(p)) }).then(
      (r) => !signal.aborted && setResult(r),
      (e) => !signal.aborted && setError(messageOf(e)),
    );
    return () => {
      signal.aborted = true;
    };
  }, [uri]);

  if (error !== null) {
    return (
      <View style={s.stack}>
        <Notice level="error">Couldn’t read the recording: {error}</Notice>
        <Button title="Try again" onPress={onRetry} />
      </View>
    );
  }
  if (!result) return <Reading done={done} />;
  if (!result.text) return <Notice level="warning">No text found in this recording.</Notice>;
  return <Result result={result} notify={notify} />;
}

function Reading({ done }: { done: number }) {
  useKeepAwake(); // A locked screen would pause the reading.
  const s = useStyles();
  const c = useTheme();
  const percent = Math.round(done * 100);
  return (
    <View style={s.reading}>
      <ActivityIndicator size="large" color={c.accent} />
      <Text style={s.muted}>{`Reading the recording… ${percent}%`}</Text>
      <View style={s.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: percent }}>
        <View style={[s.bar, { width: `${percent}%` }]} />
      </View>
    </View>
  );
}

function Result({ result, notify }: { result: RecordingText; notify: (text: string) => void }) {
  const s = useStyles();
  const [keepLines, setKeepLines] = useState(false);
  const text = keepLines ? result.lines : result.text;
  const words = text.split(/\s+/).filter(Boolean).length;
  const act = async (fn: () => Promise<unknown>, done?: string) => {
    try {
      await fn();
      if (done) notify(done);
    } catch (e) {
      notify(messageOf(e));
    }
  };
  return (
    <View style={s.stack}>
      {result.gaps ? (
        <Notice level="warning">{`The scrolling was too fast to follow in ${result.gaps === 1 ? 'one place' : `${result.gaps} places`}, so text may be missing there. Look for […].`}</Notice>
      ) : null}
      <View style={s.buttons}>
        <View style={s.button}>
          <Button title="Copy" icon="copy" onPress={() => act(() => Clipboard.setStringAsync(text), 'Copied')} />
        </View>
        <View style={s.button}>
          <Button title="Share" kind="plain" icon="share" onPress={() => act(() => Share.share({ message: text }))} />
        </View>
      </View>
      <Section footer={result.trimmed ? 'A different screen at the very start or end of the recording was left out.' : undefined}>
        <Row label="Keep line breaks" detail="As on the screen, instead of whole paragraphs" right={<Toggle label="Keep line breaks" value={keepLines} onChange={setKeepLines} />} />
        <Text style={s.text} selectable>
          {text}
        </Text>
        <Text style={s.count}>{`${words} ${words === 1 ? 'word' : 'words'}`}</Text>
      </Section>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  stack: { gap: 12 },
  reading: { alignItems: 'center', paddingVertical: 72, gap: 16 },
  muted: { color: c.muted, fontSize: 14 },
  track: { width: 220, height: 6, borderRadius: 3, backgroundColor: c.line, overflow: 'hidden' },
  bar: { height: 6, borderRadius: 3, backgroundColor: c.accentFill },
  buttons: { flexDirection: 'row', gap: 10 },
  button: { flex: 1 },
  text: { padding: 16, fontSize: 16, lineHeight: 24, color: c.text },
  count: { paddingHorizontal: 16, paddingBottom: 14, fontSize: 13, color: c.muted },
}));
