import { router } from 'expo-router';
import { ScrollView } from 'react-native';
import { Notice, Row, screen, Section, Toggle } from '../ui/components';
import { useSettings } from '../settings/SettingsContext';

export default function Home() {
  const { settings, store } = useSettings();
  const provider = store.resolveProvider('default');
  const share = store.sharePreset();
  return (
    <ScrollView style={screen.scroll} contentContainerStyle={screen.content}>
      {store.saveError ? <Notice level="error">Couldn’t save settings: {store.saveError.message}. Changes will be lost when the app closes.</Notice> : null}
      <Section title="When you share images" footer="Share screenshots or photos to OmniStitch and it runs this preset.">
        <Row label="Share preset" detail={share?.name} onPress={() => router.push('/presets')} />
        <Row label="Default provider" detail={provider?.name} onPress={() => router.push('/providers')} last />
      </Section>
      <Section title="Library">
        <Row label="Presets" detail={`${settings.presets.length} saved`} onPress={() => router.push('/presets')} />
        <Row label="Providers" detail={`${settings.providers.length} saved`} onPress={() => router.push('/providers')} last />
      </Section>
      <Section footer="Reads text on the device so cuts never go through a line. Nothing leaves your phone.">
        <Row label="Protect text when cutting" right={<Toggle value={settings.useText} onChange={(v) => store.setUseText(v)} />} last />
      </Section>
    </ScrollView>
  );
}
