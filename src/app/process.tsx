import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { PipelineAborted } from '../engine/pipeline';
import { DeviceBackend } from '../platform/deviceBackend';
import { clearOldOutputs, copyImage, outputSaver, saveImages, savedMessage, saveLabel, shareImage } from '../platform/output';
import { describeOutput, describeProgress } from '../run/format';
import { inbox } from '../run/inbox';
import { processImages, type OutputImage, type Progress } from '../run/processImages';
import type { SavedPreset } from '../settings/presets';
import { useSettings } from '../settings/SettingsContext';
import { Button, Chips, Notice, Screen, Section, Toast } from '../ui/components';
import { RecordingResult } from '../ui/RecordingResult';
import { makeStyles, useTheme } from '../ui/theme';

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Runs the share preset on the images in the inbox, or reads the text of a recording, and offers the result. */
export default function Process() {
  const { settings, store } = useSettings();
  const item = useSyncExternalStore(inbox.subscribe, inbox.get, inbox.get);
  // A preset picked here applies to these images only; the next share starts from the share preset again.
  const [choice, setChoice] = useState<{ item: number; preset: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [toast, setToast] = useState<{ text: string } | null>(null);
  const notify = useCallback((text: string) => setToast({ text }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);
  const s = useStyles();

  const chosen = choice && choice.item === item?.id ? settings.presets.find((p) => p.id === choice.preset) : undefined;
  const preset = chosen ?? store.sharePreset();

  if (!item || item.status === 'error') {
    return (
      <Screen>
        <Notice level={item ? 'error' : 'warning'}>{item ? `Couldn’t open what was shared: ${item.message}` : 'No images yet. Choose some, or share them to OmniStitch from another app.'}</Notice>
        <View style={s.below}>
          <Button title="Back to start" onPress={() => router.dismissTo('/')} />
        </View>
      </Screen>
    );
  }
  const overlay = toast ? <Toast text={toast.text} /> : null;
  if (item.status === 'ready' && item.kind === 'recording') {
    return (
      <Screen overlay={overlay}>
        <RecordingResult key={`${item.id}:${attempt}`} uri={item.uris[0]} onRetry={() => setAttempt((n) => n + 1)} notify={notify} />
      </Screen>
    );
  }
  return (
    <Screen overlay={overlay}>
      <View style={s.presets}>
        <Chips options={settings.presets.map((p) => ({ value: p.id, label: p.name }))} value={preset.id} onChange={(id) => setChoice({ item: item.id, preset: id })} />
      </View>
      {item.status === 'receiving' ? (
        <Working progress={null} />
      ) : (
        // A new key starts a fresh run and cancels the old one.
        <Run key={`${item.id}:${preset.id}:${attempt}`} uris={item.uris} preset={preset} onRetry={() => setAttempt((n) => n + 1)} notify={notify} />
      )}
    </Screen>
  );
}

function Working({ progress }: { progress: Progress | null }) {
  const s = useStyles();
  const c = useTheme();
  return (
    <View style={s.working} accessibilityLiveRegion="polite">
      <ActivityIndicator size="large" color={c.accent} />
      <Text style={s.muted}>{describeProgress(progress)}</Text>
    </View>
  );
}

function Run({ uris, preset, onRetry, notify }: { uris: string[]; preset: SavedPreset; onRetry: () => void; notify: (text: string) => void }) {
  const s = useStyles();
  const { store } = useSettings();
  const [progress, setProgress] = useState<Progress | null>(null);
  const [outputs, setOutputs] = useState<OutputImage[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const signal = { aborted: false };
    clearOldOutputs();
    processImages(uris, preset, {
      backend: new DeviceBackend(),
      ...store.runOptions(),
      signal,
      save: outputSaver(),
      onProgress: async (p) => {
        if (signal.aborted) return;
        setProgress(p);
        // Analysis keeps the JS thread busy, so let the new label (and any tap) through first.
        await new Promise((r) => setTimeout(r, 16));
      },
    }).then(
      (r) => !signal.aborted && setOutputs(r),
      (e) => !signal.aborted && !(e instanceof PipelineAborted) && setError(messageOf(e)),
    );
    return () => {
      signal.aborted = true;
    };
    // One run per mount: the parent's key covers every input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error) {
    return (
      <View style={s.stack}>
        <Notice level="error">“{preset.name}” didn’t work: {error}</Notice>
        <Button title="Try again" onPress={onRetry} />
        <Button title="Edit preset" kind="plain" onPress={() => router.push(`/presets/${preset.id}`)} />
      </View>
    );
  }
  if (!outputs) return <Working progress={progress} />;
  return <Results inputs={uris.length} outputs={outputs} notify={notify} />;
}

const countImages = (n: number) => `${n} ${n === 1 ? 'image' : 'images'}`;

function Results({ inputs, outputs, notify }: { inputs: number; outputs: OutputImage[]; notify: (text: string) => void }) {
  const s = useStyles();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      if (done) notify(done);
    } catch (e) {
      // Shown as a toast too: with many results the notice at the top can be off screen.
      setError(messageOf(e));
      notify(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (!(await saveImages(outputs))) throw new Error('OmniStitch isn’t allowed to add photos. You can change that in the system settings.');
  };
  // fitProvider puts the same warnings on every image; show each once.
  const notes = [...new Set(outputs.flatMap((o) => o.notes))];
  const many = outputs.length > 1;
  const saveButton = <Button title={many ? `${saveLabel} (${outputs.length})` : saveLabel} kind="plain" icon="save" disabled={busy} onPress={() => act(save, savedMessage)} />;
  return (
    <View style={s.stack}>
      {error ? <Notice level="error">{error}</Notice> : null}
      {notes.map((n) => (
        <Notice key={n} level="warning">
          {n}
        </Notice>
      ))}
      {many || inputs > 1 ? <Text style={s.summary}>{`${countImages(inputs)} in, ${countImages(outputs.length)} out`}</Text> : null}
      {many ? saveButton : null}
      {outputs.map((o, i) => (
        <Section key={o.uri} title={many ? `Image ${i + 1}` : undefined}>
          <Image source={{ uri: o.uri }} style={[s.preview, { aspectRatio: o.width / o.height }]} contentFit="contain" accessibilityLabel={`Result ${i + 1}, ${o.width} by ${o.height} pixels`} />
          <View style={s.actions}>
            <Text style={s.muted}>{describeOutput(o)}</Text>
            <View style={s.buttons}>
              <View style={s.button}>
                <Button title="Share" icon="share" disabled={busy} onPress={() => act(() => shareImage(o))} />
              </View>
              <View style={s.button}>
                <Button title="Copy" kind="plain" icon="copy" disabled={busy} onPress={() => act(() => copyImage(o), 'Copied')} />
              </View>
            </View>
            {many ? null : saveButton}
          </View>
        </Section>
      ))}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  presets: { marginBottom: 16 },
  below: { marginTop: 16 },
  stack: { gap: 12 },
  working: { alignItems: 'center', paddingVertical: 72, gap: 16 },
  muted: { color: c.muted, fontSize: 14 },
  summary: { color: c.muted, fontSize: 14, marginLeft: 4 },
  preview: { width: '100%', maxHeight: 460, backgroundColor: c.line },
  actions: { padding: 14, gap: 12 },
  buttons: { flexDirection: 'row', gap: 10 },
  button: { flex: 1 },
}));
