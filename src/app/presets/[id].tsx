import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { PipelineStep } from '../../engine/pipeline';
import { builtinPresets, defaultStep, newId, validatePreset, type SavedPreset } from '../../settings/presets';
import { useSettings } from '../../settings/SettingsContext';
import { Button, ConfirmButton, Field, HeaderButton, IconButton, Notice, Row, Screen, Section, TextField, Toggle } from '../../ui/components';
import { ParamEditor } from '../../ui/ParamEditor';
import { makeStyles } from '../../ui/theme';

export default function PresetEditor() {
  const st = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { settings, store, registry } = useSettings();
  const existing = settings.presets.find((p) => p.id === id);
  const isNew = !existing;
  const [draft, setDraft] = useState<SavedPreset>(() =>
    existing ? JSON.parse(JSON.stringify(existing)) : { id: newId('preset'), name: '', steps: [{ tool: 'fitProvider', params: { provider: 'default' } }] },
  );
  const [open, setOpen] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const isSharePreset = settings.sharePresetId === draft.id;
  const [useForShare, setUseForShare] = useState(isSharePreset);
  const builtin = builtinPresets.find((b) => b.id === draft.id);
  // Cheap; recomputed every render so it follows provider edits too.
  const issues = validatePreset(draft, registry, store.resolveProvider);
  const hasErrors = issues.some((i) => i.level === 'error');
  const defaultProviderName = store.resolveProvider('default')?.name ?? 'none';

  const setSteps = (fn: (steps: PipelineStep[]) => PipelineStep[]) => setDraft((d) => ({ ...d, steps: fn([...d.steps]) }));
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= draft.steps.length) return;
    setSteps((s) => (([s[i], s[j]] = [s[j], s[i]]), s));
    if (open === i) setOpen(j);
    else if (open === j) setOpen(i);
  };

  const save = () => {
    store.savePreset(draft);
    if (useForShare) store.setSharePreset(draft.id);
    router.back();
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: isNew ? 'New preset' : draft.name || 'Preset', headerRight: () => <HeaderButton title="Save" onPress={save} disabled={hasErrors} /> }} />
      {issues
        .filter((x) => x.step === undefined)
        .map((x) => (
          <View key={x.message} style={st.issue}>
            <Notice level={isNew ? 'warning' : x.level}>{x.message}</Notice>
          </View>
        ))}
      <Section>
        <Field label="Name">
          <TextField value={draft.name} onChange={(name) => setDraft((d) => ({ ...d, name }))} placeholder="e.g. Slice and square for Claude" />
        </Field>
        <Field label="Description">
          <TextField value={draft.description ?? ''} onChange={(description) => setDraft((d) => ({ ...d, description }))} multiline />
        </Field>
        <Row
          label="Run when I add images"
          detail={isSharePreset ? 'One preset always runs. To change it, turn this on for another preset.' : undefined}
          right={<Toggle label="Run when I add images" value={useForShare} onChange={setUseForShare} disabled={isSharePreset} />}
          last
        />
      </Section>

      <Section title="Steps" footer="Steps run top to bottom. Each one gets the images the step above made.">
        {draft.steps.length === 0 ? <Text style={st.empty}>No steps yet.</Text> : null}
        {draft.steps.map((step, i) => {
          let tool;
          try {
            tool = registry.get(step.tool);
          } catch {
            tool = null;
          }
          const stepIssues = issues.filter((x) => x.step === i);
          const enabled = step.enabled !== false;
          const name = tool?.name ?? step.tool;
          return (
            <View key={i} style={[st.step, i < draft.steps.length - 1 && st.stepLine]}>
              <View style={st.stepHead}>
                <View style={[st.badge, !enabled && st.badgeOff]}>
                  <Text style={[st.badgeText, !enabled && st.off]}>{i + 1}</Text>
                </View>
                <Text style={[st.stepTitle, !enabled && st.off]}>{name}</Text>
                <Toggle label={`Use step ${i + 1}, ${name}`} value={enabled} onChange={(v) => setSteps((s) => ((s[i] = { ...s[i], enabled: v ? undefined : false }), s))} />
              </View>
              {tool ? <Text style={st.stepDesc}>{tool.description}</Text> : null}
              {stepIssues.map((x) => (
                <Notice key={x.message} level={x.level}>
                  {x.message}
                </Notice>
              ))}
              <View style={st.actions}>
                {tool?.params.length ? <IconButton icon={open === i ? 'collapse' : 'edit'} label={open === i ? `Hide settings for ${name}` : `Settings for ${name}`} onPress={() => setOpen(open === i ? null : i)} /> : null}
                <View style={st.fill} />
                <IconButton icon="up" label={`Move ${name} up`} disabled={i === 0} onPress={() => move(i, -1)} />
                <IconButton icon="down" label={`Move ${name} down`} disabled={i === draft.steps.length - 1} onPress={() => move(i, 1)} />
                <IconButton
                  icon="delete"
                  label={`Remove ${name}`}
                  danger
                  onPress={() => {
                    setSteps((s) => (s.splice(i, 1), s));
                    setOpen(null);
                  }}
                />
              </View>
              {open === i && tool ? (
                <View style={st.params}>
                  <ParamEditor
                    tool={tool}
                    params={step.params ?? {}}
                    onChange={(params) => setSteps((s) => ((s[i] = { ...s[i], params }), s))}
                    providers={settings.providers}
                    defaultProviderName={defaultProviderName}
                  />
                </View>
              ) : null}
            </View>
          );
        })}
      </Section>

      {adding ? (
        <Section title="Add a step">
          {registry.list().map((t, i, all) => (
            <Row
              key={t.id}
              label={t.name}
              detail={t.description}
              icon="add"
              last={i === all.length - 1}
              onPress={() => {
                setSteps((s) => [...s, defaultStep(registry, t.id)]);
                setOpen(null);
                setAdding(false);
              }}
            />
          ))}
        </Section>
      ) : null}
      <View style={st.buttons}>
        <Button title={adding ? 'Cancel' : 'Add step'} kind="plain" icon={adding ? undefined : 'add'} onPress={() => setAdding(!adding)} />
        {builtin ? <Button title="Restore built-in steps" kind="plain" onPress={() => setDraft(JSON.parse(JSON.stringify(builtin)))} /> : null}
        {!isNew && !builtin ? (
          <ConfirmButton
            title="Delete preset"
            confirm="Tap again to delete"
            onConfirm={() => {
              store.removePreset(draft.id);
              router.back();
            }}
          />
        ) : null}
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  fill: { flex: 1 },
  issue: { marginBottom: 12 },
  empty: { padding: 16, fontSize: 15, color: c.muted },
  step: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4, gap: 6 },
  stepLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line },
  stepHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  badge: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accentSoft },
  badgeOff: { backgroundColor: c.line },
  badgeText: { fontSize: 13, fontWeight: '700', color: c.accent },
  off: { color: c.muted },
  stepTitle: { fontSize: 16, fontWeight: '600', color: c.text, flex: 1 },
  stepDesc: { fontSize: 13, lineHeight: 18, color: c.muted },
  params: { marginHorizontal: -16, marginBottom: -4, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line, backgroundColor: c.bg },
  actions: { flexDirection: 'row', marginHorizontal: -11 },
  buttons: { gap: 10 },
}));
