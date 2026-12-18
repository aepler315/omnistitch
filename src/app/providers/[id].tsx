import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Linking, ScrollView, Text } from 'react-native';
import type { ImageFormat } from '../../engine/core/types';
import { ALL_FORMATS, type ProviderLimits, type ProviderProfile } from '../../engine/providers';
import { builtinProviders, limitFields, type LimitField } from '../../settings/builtinProviders';
import { newId } from '../../settings/presets';
import { useSettings } from '../../settings/SettingsContext';
import { Button, Chips, colors, Field, NumberField, Row, screen, Section, TextField, Toggle } from '../../ui/components';

const groups: { key: LimitField['group']; title: string; footer: string }[] = [
  { key: 'hard', title: 'Limits', footer: 'The provider rejects images over these. Leave blank for no limit.' },
  { key: 'soft', title: 'What the model sees', footer: 'The provider shrinks bigger images before the model reads them, so OmniStitch can send this size and save upload time.' },
  { key: 'advanced', title: 'Many images', footer: 'Some providers lower the size limit when a request has many images.' },
];

export default function ProviderEditor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { settings, store } = useSettings();
  const existing = settings.providers.find((p) => p.id === id);
  const isNew = !existing;
  const [draft, setDraft] = useState<ProviderProfile>(() =>
    existing ? JSON.parse(JSON.stringify(existing)) : { id: newId('provider'), name: '', limits: { formats: [...ALL_FORMATS] } },
  );
  const builtin = useMemo(() => builtinProviders.find((b) => b.id === draft.id), [draft.id]);

  const setLimit = (key: keyof ProviderLimits, v: unknown) => setDraft((d) => ({ ...d, limits: { ...d.limits, [key]: v } }));
  const formats = draft.limits.formats?.length ? draft.limits.formats : ALL_FORMATS;
  const toggleFormat = (f: ImageFormat) => {
    const next = formats.includes(f) ? formats.filter((x) => x !== f) : [...formats, f];
    if (next.length) setLimit('formats', ALL_FORMATS.filter((x) => next.includes(x)));
  };

  const save = () => {
    store.saveProvider({ ...draft, name: draft.name.trim() || 'Untitled provider' });
    router.back();
  };

  return (
    <ScrollView style={screen.scroll} contentContainerStyle={screen.content} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: isNew ? 'New provider' : draft.name || 'Provider' }} />
      <Section>
        <Field label="Name">
          <TextField value={draft.name} onChange={(name) => setDraft((d) => ({ ...d, name }))} placeholder="e.g. My local model" />
        </Field>
        <Field label="Notes" last>
          <TextField value={draft.notes ?? ''} onChange={(notes) => setDraft((d) => ({ ...d, notes }))} multiline />
        </Field>
      </Section>

      {groups.map((g) => {
        const fields = limitFields.filter((f) => f.group === g.key);
        return (
          <Section key={g.key} title={g.title} footer={g.footer}>
            {fields.map((f, i) => {
              const raw = draft.limits[f.key];
              const shown = raw === undefined ? undefined : f.scale ? +(raw / f.scale).toFixed(2) : raw;
              return (
                <Field key={f.key} label={f.label} help={f.help} last={i === fields.length - 1 && g.key !== 'hard'}>
                  <NumberField
                    value={shown}
                    unit={f.unit}
                    decimals={f.decimals}
                    onChange={(v) => setLimit(f.key, v === undefined || v <= 0 ? undefined : f.scale ? Math.round(v * f.scale) : v)}
                  />
                </Field>
              );
            })}
            {g.key === 'hard' ? (
              <>
                <Row
                  label="Sizes count base64 text"
                  detail="Most APIs measure the encoded upload, about a third bigger than the file."
                  right={<Toggle value={draft.limits.bytesAreBase64 === true} onChange={(v) => setLimit('bytesAreBase64', v || undefined)} />}
                />
                <Field label="Accepted formats" last>
                  <Chips
                    options={ALL_FORMATS.map((f) => ({ value: f, label: f.toUpperCase() }))}
                    value={formats}
                    onChange={toggleFormat}
                  />
                </Field>
              </>
            ) : null}
          </Section>
        );
      })}

      {draft.source ? (
        <Text style={{ color: colors.accent, marginHorizontal: 12, marginBottom: 12 }} onPress={() => Linking.openURL(draft.source!)}>
          Where these limits come from
        </Text>
      ) : null}

      <Button title="Save" onPress={save} />
      {builtin ? <Button title="Restore built-in limits" kind="plain" onPress={() => setDraft(JSON.parse(JSON.stringify(builtin)))} /> : null}
      {!isNew && !builtin ? (
        <Button
          title="Delete provider"
          kind="danger"
          onPress={() => {
            store.removeProvider(draft.id);
            router.back();
          }}
        />
      ) : null}
    </ScrollView>
  );
}
