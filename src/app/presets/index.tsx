import { router } from 'expo-router';
import { ScrollView, Text } from 'react-native';
import { useSettings } from '../../settings/SettingsContext';
import { Button, colors, Row, screen, Section } from '../../ui/components';

export default function Presets() {
  const { settings, store, registry } = useSettings();
  const toolNames = (ids: string[]) => ids.map((t) => registry.list().find((x) => x.id === t)?.name ?? t).join(' → ');
  return (
    <ScrollView style={screen.scroll} contentContainerStyle={screen.content}>
      <Section title="Share preset" footer="Runs when you share images to OmniStitch.">
        {settings.presets.map((p, i) => (
          <Row
            key={p.id}
            label={p.name}
            onPress={() => store.setSharePreset(p.id)}
            right={settings.sharePresetId === p.id ? <Text style={{ color: colors.accent, fontSize: 18 }}>✓</Text> : undefined}
            last={i === settings.presets.length - 1}
          />
        ))}
      </Section>
      <Section title="Edit">
        {settings.presets.map((p, i) => (
          <Row
            key={p.id}
            label={p.name}
            detail={toolNames(p.steps.filter((s) => s.enabled !== false).map((s) => s.tool))}
            onPress={() => router.push(`/presets/${p.id}`)}
            last={i === settings.presets.length - 1}
          />
        ))}
      </Section>
      <Button title="New preset" onPress={() => router.push('/presets/new')} />
    </ScrollView>
  );
}
