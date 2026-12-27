import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SettingsProvider } from '../settings/SettingsContext';

// A share can open the app straight on /process; this keeps home underneath so Back works.
export const unstable_settings = { anchor: 'index' };

export default function RootLayout() {
  return (
    <SettingsProvider>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerBackTitle: 'Back' }}>
        <Stack.Screen name="index" options={{ title: 'OmniStitch' }} />
        <Stack.Screen name="process" options={{ title: 'Result' }} />
        <Stack.Screen name="providers/index" options={{ title: 'Providers' }} />
        <Stack.Screen name="providers/[id]" options={{ title: 'Provider' }} />
        <Stack.Screen name="presets/index" options={{ title: 'Presets' }} />
        <Stack.Screen name="presets/[id]" options={{ title: 'Preset' }} />
      </Stack>
    </SettingsProvider>
  );
}
