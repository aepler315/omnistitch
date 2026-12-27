import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { PipelineAborted } from '../engine/pipeline';
import { DeviceBackend } from '../platform/deviceBackend';
import { clearOldOutputs, copyImage, outputSaver, saveImages, saveLabel, shareImage } from '../platform/output';
import { describeOutput, describeProgress } from '../run/format';
import { inbox } from '../run/inbox';
import { processImages, type OutputImage, type Progress } from '../run/processImages';
import type { SavedPreset } from '../settings/presets';
import { useSettings } from '../settings/SettingsContext';
import { Button, Chips, colors, Notice, screen, Section } from '../ui/components';

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Runs the share preset on the images in the inbox and offers the result. */
export default function Process() {
  const { settings, store } = useSettings();
  const item = useSyncExternalStore(inbox.subscribe, inbox.get, inbox.get);
  // A preset picked here applies to these images only; the next share starts from the share preset again.
  const [choice, setChoice] = useState<{ item: number; preset: string } | null>(null);
  const [attempt, setAttempt] = useState(0);

  const chosen = choice && choice.item === item?.id ? settings.presets.find((p) => p.id === choice.preset) : undefined;
  const preset = chosen ?? store.sharePreset();

  if (!item || item.status === 'error') {
    return (
      <ScrollView style={screen.scroll} contentContainerStyle={screen.content}>
        <Notice level={item ? 'error' : 'warning'}>{item ? `Couldn’t open the shared images: ${item.message}` : 'No images yet. Choose some, or share them to OmniStitch from another app.'}</Notice>
        <Button title="Back to start" onPress={() => router.dismissTo('/')} />
      </ScrollView>
    );
  }
  return (
    <ScrollView style={screen.scroll} contentContainerStyle={screen.content}>
      <View style={{ marginBottom: 16 }}>
        <Chips options={settings.presets.map((p) => ({ value: p.id, label: p.name }))} value={preset.id} onChange={(id) => setChoice({ item: item.id, preset: id })} />
      </View>
      {item.status === 'receiving' ? (
        <Working progress={null} />
      ) : (
        // A new key starts a fresh run and cancels the old one.
        <Run key={`${item.id}:${preset.id}:${attempt}`} uris={item.uris} preset={preset} onRetry={() => setAttempt((n) => n + 1)} />
      )}
    </ScrollView>
  );
}

function Working({ progress }: { progress: Progress | null }) {
  return (
    <View style={s.working} accessibilityLiveRegion="polite">
      <ActivityIndicator size="large" color={colors.accent} />
      <Text style={s.muted}>{describeProgress(progress)}</Text>
    </View>
  );
}

function Run({ uris, preset, onRetry }: { uris: string[]; preset: SavedPreset; onRetry: () => void }) {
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
      <View>
        <Notice level="error">“{preset.name}” didn’t work: {error}</Notice>
        <Button title="Try again" onPress={onRetry} />
        <Button title="Edit preset" kind="plain" onPress={() => router.push(`/presets/${preset.id}`)} />
      </View>
    );
  }
  if (!outputs) return <Working progress={progress} />;
  return <Results outputs={outputs} />;
}

function Results({ outputs }: { outputs: OutputImage[] }) {
  const [status, setStatus] = useState<{ level: 'info' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<string | null>) => {
    setBusy(true);
    setStatus(null);
    try {
      const text = await fn();
      if (text) setStatus({ level: 'info', text });
    } catch (e) {
      setStatus({ level: 'error', text: messageOf(e) });
    } finally {
      setBusy(false);
    }
  };
  // fitProvider puts the same warnings on every image; show each once.
  const notes = [...new Set(outputs.flatMap((o) => o.notes))];
  const many = outputs.length > 1;
  return (
    <View>
      {notes.map((n) => (
        <Notice key={n} level="warning">
          {n}
        </Notice>
      ))}
      {status?.level === 'error' ? <Notice level="error">{status.text}</Notice> : null}
      {status?.level === 'info' ? <Text style={s.info}>{status.text}</Text> : null}
      {outputs.map((o, i) => (
        <Section key={o.uri} title={many ? `Image ${i + 1} of ${outputs.length}` : undefined} footer={describeOutput(o)}>
          <Image source={{ uri: o.uri }} style={[s.preview, { aspectRatio: o.width / o.height }]} contentFit="contain" accessibilityLabel={`Result ${i + 1}, ${o.width} by ${o.height} pixels`} />
          <View style={s.actions}>
            <View style={s.action}>
              <Button title="Share" disabled={busy} onPress={() => act(async () => (await shareImage(o), null))} />
            </View>
            <View style={s.action}>
              <Button title="Copy" kind="plain" disabled={busy} onPress={() => act(async () => (await copyImage(o), 'Copied.'))} />
            </View>
          </View>
        </Section>
      ))}
      <Button
        title={many ? `${saveLabel} (${outputs.length})` : saveLabel}
        kind="plain"
        disabled={busy}
        onPress={() =>
          act(async () => {
            if (!(await saveImages(outputs))) throw new Error('OmniStitch isn’t allowed to add photos. You can change that in the system settings.');
            return 'Saved.';
          })
        }
      />
    </View>
  );
}

const s = StyleSheet.create({
  working: { alignItems: 'center', paddingVertical: 64, gap: 16 },
  muted: { color: colors.muted, fontSize: 15 },
  info: { color: colors.muted, fontSize: 13, paddingHorizontal: 14, paddingVertical: 6 },
  preview: { width: '100%', maxHeight: 480, backgroundColor: colors.line },
  actions: { flexDirection: 'row', gap: 10, paddingHorizontal: 14, paddingBottom: 14 },
  action: { flex: 1 },
});
