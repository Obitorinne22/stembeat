// The white bottom panel, one shape for the whole app: edge to edge, the same rounded top corners as
// the dock under the tabs, cards on it with the mini-player's corners (DOCK_CARD_RADIUS).
import type { ReactNode } from 'react';
import { RotateCcw } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { dock, font, spacing } from '@/theme';
import { tr } from '@/lib/i18n';

export const DOCK_RADIUS = 30;
export const DOCK_CARD_RADIUS = 22;

export function DockPanel({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { bottom } = useSafeAreaInsets();
  return <View style={[dockPanel, { paddingBottom: Math.max(bottom, spacing[3]) }, style]}>{children}</View>;
}

export const dockPanel: ViewStyle = {
  paddingTop: spacing[3],
  paddingHorizontal: spacing[3],
  gap: spacing[2],
  backgroundColor: dock.background,
  borderTopLeftRadius: DOCK_RADIUS,
  borderTopRightRadius: DOCK_RADIUS,
  shadowColor: dock.shadow,
  shadowOpacity: 0.35,
  shadowRadius: 24,
  shadowOffset: { width: 0, height: -6 },
  elevation: 16,
};

export const dockCard: ViewStyle = {
  borderRadius: DOCK_CARD_RADIUS,
  backgroundColor: dock.card,
  borderWidth: StyleSheet.hairlineWidth,
  borderColor: dock.hairline,
};

/** The bottom row of a tool on a white panel: round reset on the left, ink «Готово» over the rest. */
export function DockActions({ onReset, onDone, resetLabel = tr('Сбросить'), doneLabel = tr('Готово'), icon }: {
  onReset?: () => void;
  onDone: () => void;
  resetLabel?: string;
  doneLabel?: string;
  /** Another glyph than the reset arrow. */
  icon?: ReactNode;
}) {
  return (
    <View style={styles.actions}>
      {onReset ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={resetLabel}
          onPress={onReset}
          style={({ pressed }) => [styles.round, pressed && styles.pressed]}
        >
          {icon ?? <RotateCcw size={20} color={dock.textPrimary} />}
        </Pressable>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={doneLabel}
        onPress={onDone}
        style={({ pressed }) => [styles.done, pressed && styles.pressed]}
      >
        <Text style={styles.doneText}>{doneLabel}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  round: { width: 50, height: 50, borderRadius: 25, backgroundColor: dock.highlight, alignItems: 'center', justifyContent: 'center' },
  done: { flex: 1, height: 50, borderRadius: 25, backgroundColor: dock.ink, alignItems: 'center', justifyContent: 'center' },
  doneText: { ...font.semibold, fontSize: 16, color: dock.card },
  pressed: { opacity: 0.75 },
});
