// The white bottom panel, one shape for the whole app: edge to edge, the same rounded top corners as
// the dock under the tabs, cards on it with the mini-player's corners (DOCK_CARD_RADIUS).
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { dock, spacing } from '@/theme';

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
