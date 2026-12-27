import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { pickImages, recoverPickedImages } from '../platform/pickImages';
import { inbox } from '../run/inbox';
import { Button, Notice, Row, Screen, Section, Toggle } from '../ui/components';
import { makeStyles } from '../ui/theme';
import { useSettings } from '../settings/SettingsContext';

function open(uris: string[]) {
  if (!uris.length) return;
  inbox.put(uris);
  router.push('/process');
}

export default function Home() {
  const s = useStyles();
  const { settings, store } = useSettings();
  const provider = store.resolveProvider('default');
  const share = store.sharePreset();
  const [pickError, setPickError] = useState<string | null>(null);
  useEffect(() => {
    recoverPickedImages().then(open, () => {});
  }, []);
  const pick = async () => {
    setPickError(null);
    try {
      open(await pickImages());
    } catch (e) {
      setPickError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <Screen>
      {store.saveError ? (
        <View style={s.gap}>
          <Notice level="error">Couldn’t save settings: {store.saveError.message}. Changes will be lost when the app closes.</Notice>
        </View>
      ) : null}
      <View style={s.hero}>
        <Text style={s.title}>Make images your AI can read</Text>
        <Text style={s.body}>Pick long screenshots or a few photos. OmniStitch cuts, stitches and resizes them to fit.</Text>
        <Button title="Choose images" icon="photos" onPress={pick} />
        {pickError ? <Notice level="error">Couldn’t open your photos: {pickError}</Notice> : null}
      </View>
      <Section title="What happens to your images" footer={Platform.OS === 'web' ? undefined : 'The same happens when you share images to OmniStitch from another app.'}>
        <Row label="Preset" detail={share?.name} onPress={() => router.push('/presets')} />
        <Row label="Fit to provider" detail={provider?.name} onPress={() => router.push('/providers')} last={Platform.OS === 'web'} />
        {Platform.OS === 'web' ? null : (
          <Row label="Protect text when cutting" detail="Finds lines of text so cuts go between them" right={<Toggle label="Protect text when cutting" value={settings.useText} onChange={(v) => store.setUseText(v)} />} last />
        )}
      </Section>
      <Text style={s.privacy}>Everything runs on this device. Your images are never uploaded.</Text>
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  gap: { marginBottom: 16 },
  hero: { backgroundColor: c.card, borderRadius: 18, borderCurve: 'continuous', padding: 20, gap: 12, marginBottom: 28 },
  title: { fontSize: 24, lineHeight: 30, fontWeight: '700', color: c.text },
  body: { fontSize: 15, lineHeight: 21, color: c.muted, marginBottom: 4 },
  privacy: { fontSize: 13, lineHeight: 18, color: c.muted, textAlign: 'center' },
}));
