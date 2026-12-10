import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SettingsProvider } from '../settings/SettingsContext';

export default function RootLayout() {
  return (
    <SettingsProvider>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerBackTitle: 'Back' }}>
        <Stack.Screen name="index" options={{ title: 'OmniStitch' }} />
        <Stack.Screen name="providers/index" options={{ title: 'Providers' }} />
        <Stack.Screen name="providers/[id]" options={{ title: 'Provider' }} />
        <Stack.Screen name="presets/index" options={{ title: 'Presets' }} />
        <Stack.Screen name="presets/[id]" options={{ title: 'Preset' }} />
      </Stack>
    </SettingsProvider>
  );
}
