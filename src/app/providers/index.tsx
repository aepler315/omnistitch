import { router } from 'expo-router';
import { limitSummary } from '../../settings/describe';
import { useSettings } from '../../settings/SettingsContext';
import { Button, ChoiceRow, Screen, Section } from '../../ui/components';

export default function Providers() {
  const { settings, store } = useSettings();
  return (
    <Screen>
      <Section title="Default provider" footer="Presets set to “Default” fit images to this provider’s limits.">
        {settings.providers.map((p, i) => (
          <ChoiceRow
            key={p.id}
            label={p.name}
            detail={limitSummary(p)}
            selected={settings.defaultProviderId === p.id}
            onSelect={() => store.setDefaultProvider(p.id)}
            onEdit={() => router.push(`/providers/${p.id}`)}
            last={i === settings.providers.length - 1}
          />
        ))}
      </Section>
      <Button title="Add provider" kind="plain" icon="add" onPress={() => router.push('/providers/new')} />
    </Screen>
  );
}
