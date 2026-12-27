import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SettingsProvider } from '../settings/SettingsContext';
import { themes, useScheme } from '../ui/theme';

// A share can open the app straight on /process; this keeps home underneath so Back works.
export const unstable_settings = { anchor: 'index' };

export default function RootLayout() {
  const scheme = useScheme();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const c = themes[scheme];
  return (
    <ThemeProvider value={{ ...base, colors: { ...base.colors, primary: c.accent, background: c.bg, card: c.bg, text: c.text, border: c.line } }}>
      <SettingsProvider>
        <StatusBar style="auto" />
        <Stack screenOptions={{ headerBackTitle: 'Back', headerShadowVisible: false }}>
          <Stack.Screen name="index" options={{ title: 'OmniStitch' }} />
          <Stack.Screen name="process" options={{ title: 'Result' }} />
          <Stack.Screen name="providers/index" options={{ title: 'Providers' }} />
          <Stack.Screen name="providers/[id]" options={{ title: 'Provider' }} />
          <Stack.Screen name="presets/index" options={{ title: 'Presets' }} />
          <Stack.Screen name="presets/[id]" options={{ title: 'Preset' }} />
        </Stack>
      </SettingsProvider>
    </ThemeProvider>
  );
}
