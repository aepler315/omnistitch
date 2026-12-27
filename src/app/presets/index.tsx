import { router } from 'expo-router';
import { useSettings } from '../../settings/SettingsContext';
import { Button, ChoiceRow, Screen, Section } from '../../ui/components';

export default function Presets() {
  const { settings, store, registry } = useSettings();
  const toolNames = (ids: string[]) => ids.map((t) => registry.list().find((x) => x.id === t)?.name ?? t).join(' → ');
  return (
    <Screen>
      <Section title="Run when you add images" footer="You can still switch to another preset on the result screen.">
        {settings.presets.map((p, i) => (
          <ChoiceRow
            key={p.id}
            label={p.name}
            detail={toolNames(p.steps.filter((s) => s.enabled !== false).map((s) => s.tool))}
            selected={settings.sharePresetId === p.id}
            onSelect={() => store.setSharePreset(p.id)}
            onEdit={() => router.push(`/presets/${p.id}`)}
            last={i === settings.presets.length - 1}
          />
        ))}
      </Section>
      <Button title="New preset" kind="plain" icon="add" onPress={() => router.push('/presets/new')} />
    </Screen>
  );
}
