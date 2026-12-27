/** Colours for light and dark mode, and a helper to build styles from them. */
import { StyleSheet, useColorScheme, type TextStyle } from 'react-native';

const light = {
  bg: '#F4F5F8',
  card: '#FFFFFF',
  text: '#14161A',
  muted: '#5F646E',
  line: '#E1E4EA',
  input: '#F7F8FA',
  inputLine: '#838996',
  /** Text, icons and outlines. */
  accent: '#1D4ED8',
  /** Filled buttons and chips, under white text. */
  accentFill: '#2563EB',
  accentSoft: '#E6EDFF',
  danger: '#B91C1C',
  dangerSoft: '#FDECEC',
  warn: '#8A4B08',
  warnSoft: '#FDF3E1',
  toast: '#22262E',
};

export type Theme = typeof light;

const dark: Theme = {
  bg: '#0E1014',
  card: '#1A1D23',
  text: '#F1F3F7',
  muted: '#A3A9B5',
  line: '#2C313A',
  input: '#121419',
  inputLine: '#6F7683',
  accent: '#8FB1FF',
  accentFill: '#2F62E3',
  accentSoft: '#202C49',
  danger: '#FF9B9B',
  dangerSoft: '#3A1E20',
  warn: '#F2BE72',
  warnSoft: '#352817',
  toast: '#363C47',
};

export const themes = { light, dark };

export const useScheme = (): 'light' | 'dark' => (useColorScheme() === 'dark' ? 'dark' : 'light');
export const useTheme = (): Theme => themes[useScheme()];

/** Like StyleSheet.create, but with the current colours: `const useStyles = makeStyles((c) => ({ … }))`. */
export function makeStyles<T extends Record<string, TextStyle>>(build: (c: Theme) => T): () => T {
  const sheets = { light: StyleSheet.create(build(light)), dark: StyleSheet.create(build(dark)) };
  return function useStyles() {
    return sheets[useScheme()];
  };
}
