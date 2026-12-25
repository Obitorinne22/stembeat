// The one way to close a pull-up screen or sheet in Hella Sound: a small bar at the top
// (no chevron-down buttons). The screen hands its drag-to-close handlers to the strip around it;
// a tap on the bar also closes, and screen readers get it as a «Закрыть» button.
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import { dock, themed, shine } from '@/theme';
import { tr } from '@/lib/i18n';

export function Grabber({ onClose, onLight, label = tr('Закрыть'), style }: {
  onClose?: () => void;
  onLight?: boolean;
  label?: string;
  style?: ViewStyle;
}) {
  const bar = <View style={[styles.bar, { backgroundColor: onLight ? `${dock.ink}33` : shine(0.3) }]} />;
  if (!onClose) return <View style={[styles.wrap, style]}>{bar}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={tr('Или потяни вниз')}
      onPress={onClose}
      hitSlop={{ top: 10, bottom: 10, left: 30, right: 30 }}
      style={[styles.wrap, style]}
    >
      {bar}
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 12 },
  bar: { width: 40, height: 5, borderRadius: 3 },
}));
