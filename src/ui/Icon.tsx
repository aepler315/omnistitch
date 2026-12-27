import { SymbolView, type SymbolViewProps } from 'expo-symbols';

/** SF Symbols on iOS, Material Symbols on Android and web. */
const icons = {
  photos: { ios: 'photo.on.rectangle.angled', android: 'photo_library', web: 'photo_library' },
  recording: { ios: 'text.viewfinder', android: 'screen_record', web: 'screen_record' },
  share: { ios: 'square.and.arrow.up', android: 'share', web: 'share' },
  copy: { ios: 'doc.on.doc', android: 'content_copy', web: 'content_copy' },
  save: { ios: 'square.and.arrow.down', android: 'download', web: 'download' },
  edit: { ios: 'slider.horizontal.3', android: 'tune', web: 'tune' },
  add: { ios: 'plus', android: 'add', web: 'add' },
  up: { ios: 'arrow.up', android: 'arrow_upward', web: 'arrow_upward' },
  down: { ios: 'arrow.down', android: 'arrow_downward', web: 'arrow_downward' },
  delete: { ios: 'trash', android: 'delete', web: 'delete' },
  chevron: { ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' },
  expand: { ios: 'chevron.down', android: 'keyboard_arrow_down', web: 'keyboard_arrow_down' },
  collapse: { ios: 'chevron.up', android: 'keyboard_arrow_up', web: 'keyboard_arrow_up' },
  selected: { ios: 'checkmark.circle.fill', android: 'check_circle', web: 'check_circle' },
  unselected: { ios: 'circle', android: 'radio_button_unchecked', web: 'radio_button_unchecked' },
  warning: { ios: 'exclamationmark.triangle', android: 'warning', web: 'warning' },
  error: { ios: 'exclamationmark.circle', android: 'error', web: 'error' },
} satisfies Record<string, SymbolViewProps['name']>;

export type IconName = keyof typeof icons;

export function Icon({ name, color, size = 22 }: { name: IconName; color: string; size?: number }) {
  return <SymbolView name={icons[name]} tintColor={color} size={size} />;
}
