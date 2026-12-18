/** Small building blocks for the settings screens. Step 4 polishes the look. */
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

export const colors = {
  bg: '#F2F2F7',
  card: '#FFFFFF',
  text: '#111111',
  muted: '#6B6B70',
  line: '#E2E2E6',
  accent: '#2563EB',
  danger: '#DC2626',
  warn: '#B45309',
};

export function Section({ title, footer, children }: { title?: string; footer?: string; children: ReactNode }) {
  return (
    <View style={s.section}>
      {title ? <Text style={s.sectionTitle}>{title.toUpperCase()}</Text> : null}
      <View style={s.card}>{children}</View>
      {footer ? <Text style={s.footer}>{footer}</Text> : null}
    </View>
  );
}

export function Row({ label, detail, onPress, right, last }: { label: string; detail?: string; onPress?: () => void; right?: ReactNode; last?: boolean }) {
  const body = (
    <View style={[s.row, !last && s.rowLine]}>
      <View style={{ flex: 1 }}>
        <Text style={s.label}>{label}</Text>
        {detail ? <Text style={s.detail}>{detail}</Text> : null}
      </View>
      {right ?? (onPress ? <Text style={s.chevron}>›</Text> : null)}
    </View>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => pressed && { opacity: 0.6 }}>
      {body}
    </Pressable>
  ) : (
    body
  );
}

export function Field({ label, help, children, last }: { label: string; help?: string; children: ReactNode; last?: boolean }) {
  return (
    <View style={[s.field, !last && s.rowLine]}>
      <Text style={s.label}>{label}</Text>
      {help ? <Text style={s.detail}>{help}</Text> : null}
      <View style={{ marginTop: 6 }}>{children}</View>
    </View>
  );
}

export function TextField({ value, onChange, placeholder, multiline }: { value: string; onChange: (v: string) => void; placeholder?: string; multiline?: boolean }) {
  return <TextInput style={[s.input, multiline && { minHeight: 96, textAlignVertical: 'top' }]} value={value} onChangeText={onChange} placeholder={placeholder} multiline={multiline} />;
}

/**
 * Number input that keeps the user's text while typing ("1." or "") and
 * reports a number, or undefined when empty.
 */
export function NumberField({ value, onChange, unit, decimals, placeholder }: { value: number | undefined; onChange: (v: number | undefined) => void; unit?: string; decimals?: boolean; placeholder?: string }) {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  const [last, setLast] = useState(value);
  // Resync the text only when the value changes from outside (e.g. "Restore").
  if (value !== last) {
    setLast(value);
    const parsed = text.trim() === '' ? undefined : Number(text.replace(',', '.'));
    if (parsed !== value) setText(value === undefined ? '' : String(value));
  }
  return (
    <View style={s.inline}>
      <TextInput
        style={[s.input, { flex: 1 }]}
        value={text}
        placeholder={placeholder ?? 'No limit'}
        keyboardType={decimals ? 'decimal-pad' : 'number-pad'}
        onChangeText={(t) => {
          setText(t);
          const n = t.trim() === '' ? undefined : Number(t.replace(',', '.'));
          if (n === undefined || Number.isFinite(n)) onChange(n === undefined ? undefined : decimals ? n : Math.round(n));
        }}
      />
      {unit ? <Text style={s.unit}>{unit}</Text> : null}
    </View>
  );
}

export function Toggle({ value, onChange, disabled }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return <Switch value={value} onValueChange={onChange} disabled={disabled} />;
}

/** Pick one (or several, with `multi`) from a short list. */
export function Chips<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T | T[]; onChange: (v: T) => void }) {
  const selected = (v: T) => (Array.isArray(value) ? value.includes(v) : value === v);
  return (
    <View style={s.chips}>
      {options.map((o) => (
        <Pressable
          key={o.value}
          accessibilityRole="button"
          accessibilityState={{ selected: selected(o.value) }}
          onPress={() => onChange(o.value)}
          style={[s.chip, selected(o.value) && s.chipOn]}
        >
          <Text style={[s.chipText, selected(o.value) && s.chipTextOn]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Button({ title, onPress, kind = 'primary', disabled }: { title: string; onPress: () => void; kind?: 'primary' | 'plain' | 'danger'; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [s.button, kind === 'primary' && s.buttonPrimary, (pressed || disabled) && { opacity: 0.5 }]}
    >
      <Text style={[s.buttonText, kind === 'primary' && { color: '#fff' }, kind === 'danger' && { color: colors.danger }]}>{title}</Text>
    </Pressable>
  );
}

export function Notice({ level, children }: { level: 'error' | 'warning'; children: ReactNode }) {
  return <Text style={[s.notice, { color: level === 'error' ? colors.danger : colors.warn }]}>{children}</Text>;
}

export const screen = StyleSheet.create({
  scroll: { backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 48 },
});

const s = StyleSheet.create({
  section: { marginBottom: 24 },
  sectionTitle: { fontSize: 12, color: colors.muted, marginBottom: 6, marginLeft: 12 },
  card: { backgroundColor: colors.card, borderRadius: 12, overflow: 'hidden' },
  footer: { fontSize: 12, color: colors.muted, marginTop: 6, marginHorizontal: 12 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12, minHeight: 48 },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  field: { paddingHorizontal: 14, paddingVertical: 12 },
  label: { fontSize: 16, color: colors.text },
  detail: { fontSize: 13, color: colors.muted, marginTop: 2 },
  chevron: { fontSize: 22, color: colors.muted, marginLeft: 8 },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 16, color: colors.text, backgroundColor: '#FAFAFA' },
  inline: { flexDirection: 'row', alignItems: 'center' },
  unit: { marginLeft: 8, color: colors.muted, minWidth: 28 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: colors.line, backgroundColor: '#FAFAFA' },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.text, fontSize: 14 },
  chipTextOn: { color: '#fff' },
  button: { paddingVertical: 12, paddingHorizontal: 16, borderRadius: 10, alignItems: 'center', marginTop: 10, backgroundColor: colors.card },
  buttonPrimary: { backgroundColor: colors.accent },
  buttonText: { fontSize: 16, color: colors.accent, fontWeight: '600' },
  notice: { fontSize: 13, paddingHorizontal: 14, paddingVertical: 6 },
});
