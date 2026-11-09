// Frosted-glass surface for buttons, the bottom island and the mini-player: blur of what is behind,
// a faint white tint, a hairline light border and a soft top highlight.
import { BlurView } from 'expo-blur';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

export const glass = {
  fill: 'rgba(255,255,255,0.07)',
  fillStrong: 'rgba(255,255,255,0.14)',
  fillDark: 'rgba(10,10,14,0.55)',
  border: 'rgba(255,255,255,0.16)',
  borderStrong: 'rgba(255,255,255,0.28)',
} as const;

export function Glass({
  children,
  style,
  strong,
  dark,
  intensity = 28,
}: {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  strong?: boolean;
  dark?: boolean;
  intensity?: number;
}) {
  return (
    <View
      style={[
        {
          overflow: 'hidden',
          borderWidth: StyleSheet.hairlineWidth * 2,
          borderColor: strong ? glass.borderStrong : glass.border,
        },
        style,
      ]}
    >
      <BlurView intensity={intensity} tint="dark" style={StyleSheet.absoluteFill} />
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: dark ? glass.fillDark : strong ? glass.fillStrong : glass.fill }]}
      />
      {children}
    </View>
  );
}
