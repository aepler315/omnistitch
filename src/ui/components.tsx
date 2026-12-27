/** Building blocks shared by every screen. Colours come from theme.ts. */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from './Icon';
import { makeStyles, useTheme } from './theme';

/** Scrolling page with a readable width on tablets and desktop. `overlay` stays in place above the content. */
export function Screen({ children, overlay }: { children: ReactNode; overlay?: ReactNode }) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View style={s.screen}>
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 48 }]} contentInsetAdjustmentBehavior="automatic" automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
      {overlay}
    </View>
  );
}

export function Section({ title, footer, children }: { title?: string; footer?: string; children: ReactNode }) {
  const s = useStyles();
  return (
    <View style={s.section}>
      {title ? (
        <Text style={s.sectionTitle} accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      <View style={s.card}>{children}</View>
      {footer ? <Text style={s.footer}>{footer}</Text> : null}
    </View>
  );
}

export function Row({ label, detail, onPress, right, icon = 'chevron', last }: { label: string; detail?: string; onPress?: () => void; right?: ReactNode; icon?: IconName; last?: boolean }) {
  const s = useStyles();
  const c = useTheme();
  const body = (
    <View style={[s.row, !last && s.rowLine]}>
      <View style={s.fill}>
        <Text style={s.label}>{label}</Text>
        {detail ? <Text style={s.detail}>{detail}</Text> : null}
      </View>
      {right ?? (onPress ? <Icon name={icon} color={c.muted} size={20} /> : null)}
    </View>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => pressed && s.pressed}>
      {body}
    </Pressable>
  ) : (
    body
  );
}

/** One choice in a list: tap to pick it, or use the button on the right to edit it. */
export function ChoiceRow({ label, detail, selected, onSelect, onEdit, last }: { label: string; detail?: string; selected: boolean; onSelect: () => void; onEdit: () => void; last?: boolean }) {
  const s = useStyles();
  const c = useTheme();
  return (
    <View style={[s.choice, !last && s.rowLine]}>
      <Pressable accessibilityRole="radio" aria-checked={selected} onPress={onSelect} style={({ pressed }) => [s.choiceMain, pressed && s.pressed]}>
        <Icon name={selected ? 'selected' : 'unselected'} color={selected ? c.accent : c.inputLine} size={24} />
        <View style={s.fill}>
          <Text style={[s.label, selected && s.strong]}>{label}</Text>
          {detail ? <Text style={s.detail}>{detail}</Text> : null}
        </View>
      </Pressable>
      <IconButton icon="edit" label={`Edit ${label}`} onPress={onEdit} />
    </View>
  );
}

export function IconButton({ icon, label, onPress, disabled, danger }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  const s = useStyles();
  const c = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={({ pressed }) => [s.iconButton, disabled ? s.disabled : pressed && s.pressed]}>
      <Icon name={icon} color={danger ? c.danger : c.accent} />
    </Pressable>
  );
}

/** Gives the input inside a Field the field's label for screen readers. */
const FieldLabel = createContext<string | undefined>(undefined);

export function Field({ label, help, children, last }: { label: string; help?: string; children: ReactNode; last?: boolean }) {
  const s = useStyles();
  return (
    <View style={[s.field, !last && s.rowLine]}>
      <Text style={s.label}>{label}</Text>
      {help ? <Text style={s.detail}>{help}</Text> : null}
      <View style={s.fieldInput}>
        <FieldLabel.Provider value={label}>{children}</FieldLabel.Provider>
      </View>
    </View>
  );
}

export function TextField({ value, onChange, placeholder, multiline }: { value: string; onChange: (v: string) => void; placeholder?: string; multiline?: boolean }) {
  const s = useStyles();
  const c = useTheme();
  return (
    <TextInput
      accessibilityLabel={useContext(FieldLabel)}
      style={[s.input, multiline && s.multiline]}
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      placeholderTextColor={c.muted}
      multiline={multiline}
    />
  );
}

/**
 * Number input that keeps the user's text while typing ("1." or "") and
 * reports a number, or undefined when empty.
 */
export function NumberField({ value, onChange, unit, decimals, placeholder }: { value: number | undefined; onChange: (v: number | undefined) => void; unit?: string; decimals?: boolean; placeholder?: string }) {
  const s = useStyles();
  const c = useTheme();
  const label = useContext(FieldLabel);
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
        accessibilityLabel={label && unit ? `${label}, ${unit}` : label}
        style={[s.input, s.inlineInput]}
        value={text}
        placeholder={placeholder ?? 'No limit'}
        placeholderTextColor={c.muted}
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

export function Toggle({ value, onChange, disabled, label }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  const c = useTheme();
  // react-native-web colours the "on" thumb separately.
  const web = Platform.OS === 'web' ? { activeThumbColor: '#FFFFFF' } : null;
  return <Switch accessibilityLabel={label} value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: c.accentFill, false: c.inputLine }} thumbColor="#FFFFFF" {...web} />;
}

/** Pick one (or several, when `value` is a list) from a short list. */
export function Chips<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T | T[]; onChange: (v: T) => void }) {
  const s = useStyles();
  const many = Array.isArray(value);
  const selected = (v: T) => (many ? value.includes(v) : value === v);
  return (
    <View style={s.chips} accessibilityRole={many ? undefined : 'radiogroup'}>
      {options.map((o) => (
        <Pressable
          key={o.value}
          accessibilityRole={many ? 'checkbox' : 'radio'}
          aria-checked={selected(o.value)}
          hitSlop={4}
          onPress={() => onChange(o.value)}
          style={({ pressed }) => [s.chip, selected(o.value) && s.chipOn, pressed && s.pressed]}
        >
          <Text style={[s.chipText, selected(o.value) && s.chipTextOn]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Button({ title, onPress, kind = 'primary', icon, disabled }: { title: string; onPress: () => void; kind?: 'primary' | 'plain' | 'danger'; icon?: IconName; disabled?: boolean }) {
  const s = useStyles();
  const c = useTheme();
  const color = kind === 'primary' ? '#FFFFFF' : kind === 'danger' ? c.danger : c.accent;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [s.button, kind === 'primary' ? s.buttonPrimary : kind === 'danger' ? s.buttonDanger : s.buttonPlain, disabled ? s.disabled : pressed && s.pressed]}
    >
      {icon ? <Icon name={icon} color={color} size={20} /> : null}
      <Text style={[s.buttonText, { color }]}>{title}</Text>
    </Pressable>
  );
}

/** Asks for a second tap before doing something that can't be undone. */
export function ConfirmButton({ title, confirm, onConfirm }: { title: string; confirm: string; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return <Button title={armed ? confirm : title} kind="danger" icon="delete" onPress={() => (armed ? onConfirm() : setArmed(true))} />;
}

/** Text button for the header, e.g. Save. */
export function HeaderButton({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  const s = useStyles();
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} hitSlop={8} style={({ pressed }) => [s.headerButton, disabled ? s.disabled : pressed && s.pressed]}>
      <Text style={s.headerButtonText}>{title}</Text>
    </Pressable>
  );
}

export function Notice({ level, children }: { level: 'error' | 'warning'; children: ReactNode }) {
  const s = useStyles();
  const c = useTheme();
  const color = level === 'error' ? c.danger : c.warn;
  return (
    <View style={[s.notice, { backgroundColor: level === 'error' ? c.dangerSoft : c.warnSoft }]} accessibilityLiveRegion="polite">
      <Icon name={level} color={color} size={18} />
      <Text style={[s.noticeText, { color }]}>{children}</Text>
    </View>
  );
}

/** Short message at the bottom of the screen; pass it as a Screen's `overlay`. */
export function Toast({ text }: { text: string }) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.toastWrap, { bottom: insets.bottom + 20 }]}>
      <View style={s.toast} accessibilityLiveRegion="polite">
        <Text style={s.toastText}>{text}</Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  screen: { flex: 1, backgroundColor: c.bg },
  content: { padding: 16, width: '100%', maxWidth: 640, alignSelf: 'center' },
  fill: { flex: 1 },
  pressed: { opacity: 0.6 },
  disabled: { opacity: 0.35 },
  strong: { fontWeight: '600' },
  section: { marginBottom: 24 },
  sectionTitle: { fontSize: 14, fontWeight: '600', color: c.muted, marginBottom: 8, marginLeft: 4 },
  card: { backgroundColor: c.card, borderRadius: 14, borderCurve: 'continuous', overflow: 'hidden' },
  footer: { fontSize: 13, lineHeight: 18, color: c.muted, marginTop: 8, marginHorizontal: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 52 },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line },
  choice: { flexDirection: 'row', alignItems: 'center', paddingRight: 6 },
  choiceMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 14, paddingVertical: 12, minHeight: 56 },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  field: { paddingHorizontal: 16, paddingVertical: 12 },
  fieldInput: { marginTop: 8 },
  label: { fontSize: 16, color: c.text },
  detail: { fontSize: 13, lineHeight: 18, color: c.muted, marginTop: 2 },
  input: { borderWidth: 1, borderColor: c.inputLine, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: c.text, backgroundColor: c.input },
  multiline: { minHeight: 88, textAlignVertical: 'top' },
  inline: { flexDirection: 'row', alignItems: 'center' },
  // Browsers give inputs a minimum width; without this the unit is pushed off narrow screens.
  inlineInput: { flex: 1, minWidth: 0 },
  unit: { marginLeft: 10, color: c.muted, minWidth: 28, fontSize: 15 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, borderWidth: 1, borderColor: c.inputLine, backgroundColor: c.card },
  chipOn: { backgroundColor: c.accentFill, borderColor: c.accentFill },
  chipText: { color: c.text, fontSize: 14 },
  chipTextOn: { color: '#FFFFFF', fontWeight: '600' },
  button: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', minHeight: 48, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 12, borderCurve: 'continuous' },
  buttonPrimary: { backgroundColor: c.accentFill },
  buttonPlain: { backgroundColor: c.accentSoft },
  buttonDanger: { backgroundColor: c.dangerSoft },
  buttonText: { fontSize: 16, fontWeight: '600' },
  headerButton: { paddingHorizontal: 12, paddingVertical: 8 },
  headerButtonText: { fontSize: 17, fontWeight: '600', color: c.accent },
  notice: { flexDirection: 'row', gap: 10, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
  noticeText: { flex: 1, fontSize: 14, lineHeight: 19 },
  toastWrap: { position: 'absolute', left: 16, right: 16, alignItems: 'center', pointerEvents: 'none' },
  toast: { backgroundColor: c.toast, borderRadius: 22, paddingHorizontal: 18, paddingVertical: 11 },
  toastText: { color: '#FFFFFF', fontSize: 15 },
}));
