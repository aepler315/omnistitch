import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { PipelineStep } from '../../engine/pipeline';
import { builtinPresets, defaultStep, newId, SHARE_PRESET_ID, validatePreset, type SavedPreset } from '../../settings/presets';
import { useSettings } from '../../settings/SettingsContext';
import { Button, Chips, colors, Field, Notice, Row, screen, Section, TextField, Toggle } from '../../ui/components';
import { ParamEditor } from '../../ui/ParamEditor';

export default function PresetEditor() {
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
    <ScrollView style={screen.scroll} contentContainerStyle={screen.content} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: isNew ? 'New preset' : draft.name || 'Preset' }} />
      <Section>
        <Field label="Name">
          <TextField value={draft.name} onChange={(name) => setDraft((d) => ({ ...d, name }))} placeholder="e.g. Slice and square for Claude" />
        </Field>
        <Field label="Description">
          <TextField value={draft.description ?? ''} onChange={(description) => setDraft((d) => ({ ...d, description }))} multiline />
        </Field>
        <Row
          label="Use when sharing"
          detail={isSharePreset ? 'Sharing always runs one preset. To change it, turn this on for another preset.' : draft.id === SHARE_PRESET_ID ? 'The built-in share preset.' : undefined}
          right={<Toggle value={useForShare} onChange={setUseForShare} disabled={isSharePreset} />}
          last
        />
      </Section>

      <Section title="Steps" footer="Steps run top to bottom. Each one gets the images the step above made.">
        {draft.steps.length === 0 ? <Notice level="warning">No steps yet.</Notice> : null}
        {draft.steps.map((step, i) => {
          let tool;
          try {
            tool = registry.get(step.tool);
          } catch {
            tool = null;
          }
          const stepIssues = issues.filter((x) => x.step === i);
          const enabled = step.enabled !== false;
          return (
            <View key={i} style={[st.step, i < draft.steps.length - 1 && st.stepLine]}>
              <Pressable onPress={() => setOpen(open === i ? null : i)} style={st.stepHead}>
                <Text style={[st.stepTitle, !enabled && { color: colors.muted }]}>
                  {i + 1}. {tool?.name ?? step.tool}
                </Text>
                <Toggle value={enabled} onChange={(v) => setSteps((s) => ((s[i] = { ...s[i], enabled: v ? undefined : false }), s))} />
              </Pressable>
              {tool && open !== i ? <Text style={st.stepDesc}>{tool.description}</Text> : null}
              {stepIssues.map((x, k) => (
                <Notice key={k} level={x.level}>
                  {x.message}
                </Notice>
              ))}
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
              <View style={st.actions}>
                <Text style={st.action} onPress={() => setOpen(open === i ? null : i)}>
                  {open === i ? 'Done' : 'Settings'}
                </Text>
                <Text style={st.action} onPress={() => move(i, -1)}>
                  Up
                </Text>
                <Text style={st.action} onPress={() => move(i, 1)}>
                  Down
                </Text>
                <Text
                  style={[st.action, { color: colors.danger }]}
                  onPress={() => {
                    setSteps((s) => (s.splice(i, 1), s));
                    setOpen(null);
                  }}
                >
                  Remove
                </Text>
              </View>
            </View>
          );
        })}
      </Section>

      {adding ? (
        <Section title="Add a step">
          <Field label="Tool" last>
            <Chips
              options={registry.list().map((t) => ({ value: t.id, label: t.name }))}
              value=""
              onChange={(toolId) => {
                setSteps((s) => [...s, defaultStep(registry, toolId)]);
                setOpen(draft.steps.length);
                setAdding(false);
              }}
            />
          </Field>
        </Section>
      ) : (
        <Button title="Add step" kind="plain" onPress={() => setAdding(true)} />
      )}

      {issues
        .filter((x) => x.step === undefined)
        .map((x, k) => (
          <Notice key={k} level={x.level}>
            {x.message}
          </Notice>
        ))}
      <Button title="Save" onPress={save} disabled={hasErrors} />
      {builtin ? <Button title="Restore built-in steps" kind="plain" onPress={() => setDraft(JSON.parse(JSON.stringify(builtin)))} /> : null}
      {!isNew && !builtin ? (
        <Button
          title="Delete preset"
          kind="danger"
          onPress={() => {
            store.removePreset(draft.id);
            router.back();
          }}
        />
      ) : null}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  step: { paddingHorizontal: 14, paddingVertical: 10 },
  stepLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  stepHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepTitle: { fontSize: 16, fontWeight: '600', color: colors.text, flex: 1 },
  stepDesc: { fontSize: 13, color: colors.muted, marginTop: 2 },
  params: { marginTop: 8, marginHorizontal: -14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  actions: { flexDirection: 'row', gap: 18, marginTop: 8 },
  action: { color: colors.accent, fontSize: 14 },
});
