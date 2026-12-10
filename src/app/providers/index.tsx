import { router } from 'expo-router';
import { ScrollView, Text } from 'react-native';
import { limitSummary } from '../../settings/describe';
import { useSettings } from '../../settings/SettingsContext';
import { Button, colors, Row, screen, Section } from '../../ui/components';

export default function Providers() {
  const { settings, store } = useSettings();
  return (
    <ScrollView style={screen.scroll} contentContainerStyle={screen.content}>
      <Section title="Default provider" footer="Presets that say “Default” fit images to this provider.">
        {settings.providers.map((p, i) => (
          <Row
            key={p.id}
            label={p.name}
            detail={limitSummary(p)}
            onPress={() => store.setDefaultProvider(p.id)}
            right={settings.defaultProviderId === p.id ? <Text style={{ color: colors.accent, fontSize: 18 }}>✓</Text> : undefined}
            last={i === settings.providers.length - 1}
          />
        ))}
      </Section>
      <Section title="Edit">
        {settings.providers.map((p, i) => (
          <Row key={p.id} label={p.name} detail={p.builtin ? 'Built-in' : 'Custom'} onPress={() => router.push(`/providers/${p.id}`)} last={i === settings.providers.length - 1} />
        ))}
      </Section>
      <Button title="Add provider" onPress={() => router.push('/providers/new')} />
    </ScrollView>
  );
}
