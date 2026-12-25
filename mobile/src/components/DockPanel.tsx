// The bottom panel of a tool, one shape for the whole app: a floating plate of the same glass as the
// tab bar and the mini-player (user, 2026-12-25; it was white before), cards on it with DOCK_CARD_RADIUS.
import type { ReactNode } from 'react';
import { RotateCcw } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { dock, font, spacing, themed } from '@/theme';
import { LiquidGlass } from './LiquidGlass';
import { tr } from '@/lib/i18n';

export const DOCK_RADIUS = 30;
export const DOCK_CARD_RADIUS = 22;

export function DockPanel({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { bottom } = useSafeAreaInsets();
  return (
    <LiquidGlass light radius={DOCK_RADIUS} style={[dockPanel, { marginBottom: Math.max(bottom - 10, spacing[2]) }, style]}>
      {children}
    </LiquidGlass>
  );
}

const dockPanel: ViewStyle = { marginHorizontal: spacing[2], paddingVertical: spacing[3], paddingHorizontal: spacing[3], gap: spacing[2] };

export const dockCard: ViewStyle = themed(() => ({
  borderRadius: DOCK_CARD_RADIUS,
  backgroundColor: dock.card,
  borderWidth: StyleSheet.hairlineWidth,
  borderColor: dock.hairline,
}));

/** The bottom row of a tool on the glass panel: round reset on the left, ink «Готово» over the rest. */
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

const styles = themed(() => StyleSheet.create({
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  round: { width: 50, height: 50, borderRadius: 25, backgroundColor: dock.highlight, alignItems: 'center', justifyContent: 'center' },
  done: { flex: 1, height: 50, borderRadius: 25, backgroundColor: dock.ink, alignItems: 'center', justifyContent: 'center' },
  doneText: { ...font.semibold, fontSize: 16, color: dock.onInk },
  pressed: { opacity: 0.75 },
}));
