// Floating controls made of glass, like Apple Music's (user, 2026-12-25): the tab bar, the
// mini-player, «+», round buttons over a cover. On iOS 26 and later it is Apple's own Liquid Glass;
// on older iPhones and Android a blur with a dark tint, a sheen and a bright rim that looks close.
// The tint is always there: white text must stay readable over a white cover too.
import { BlurTargetView, BlurView } from 'expo-blur';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, type ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { create } from 'zustand';

import { studio, isLight, scheme } from '@/theme';

/** Apple's real glass is there (iOS 26+, and not one of the early betas without the API). */
export const LIQUID = Platform.OS === 'ios' && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

/** Android blurs only what it is pointed at: the view of each tab's screen, by route name. */
type Target = NonNullable<React.ComponentProps<typeof BlurView>['blurTarget']>['current'];
const useTargets = create<{ nodes: Record<string, Target> }>(() => ({ nodes: {} }));

export function GlassBackground({ name, children }: { name: string; children: ReactNode }) {
  // Stable: a new callback on every render would take the target away from the glass and give it back.
  const keep = useCallback(
    (node: Target) => {
      if (useTargets.getState().nodes[name] !== node) useTargets.setState((s) => ({ nodes: { ...s.nodes, [name]: node } }));
    },
    [name],
  );
  if (Platform.OS !== 'android') return children;
  return (
    <BlurTargetView style={{ flex: 1 }} ref={keep}>
      {children}
    </BlurTargetView>
  );
}

export function LiquidGlass({
  radius,
  style,
  children,
  interactive,
  light,
  over,
  behind,
}: {
  radius: number;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  /** Buttons: Apple's glass bulges and shines under the finger. */
  interactive?: boolean;
  /** Less tint, for small buttons that lie on an already dark blurred screen. */
  light?: boolean;
  /** Android: the tab route whose screen is behind. */
  over?: string;
  /** Android, where the glass cannot blur (it lies inside the screen itself): the colours to show
   * through it instead of a grey plate, a <Backdrop still>. */
  behind?: ReactNode;
}) {
  const day = isLight();
  const target = useTargets((s) => (over ? s.nodes[over] : null)) ?? null;
  // Below Android 12 there is no fast blur: a dark plate that text reads on.
  const node = Number(Platform.Version) >= 31 ? target : null;
  if (LIQUID) {
    return (
      <GlassView
        glassEffectStyle="regular"
        colorScheme={scheme()}
        tintColor={day ? `rgba(255,255,255,${light ? 0.2 : 0.45})` : `rgba(10,10,10,${light ? 0.12 : 0.5})`}
        isInteractive={interactive}
        style={[style, { borderRadius: radius }]}
      >
        {children}
      </GlassView>
    );
  }
  const solid = Platform.OS === 'android' && !node;
  return (
    <View style={[style, { borderRadius: radius }]}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}>
        {/* Small buttons on a blurred screen have nothing to blur: a clear tint is the same picture. */}
        {light || solid ? null : (
          <BlurView
            intensity={46}
            tint={scheme()}
            blurMethod="dimezisBlurViewSdk31Plus"
            blurTarget={node ? { current: node } : undefined}
            style={StyleSheet.absoluteFill}
          />
        )}
        {solid && !light && behind ? (
          <>
            <View style={[StyleSheet.absoluteFill, { backgroundColor: studio.backgroundBody }]} />
            {behind}
          </>
        ) : null}
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: day
                ? `rgba(252,251,248,${light ? 0.42 : solid ? (behind ? 0.5 : 0.95) : 0.62})`
                : light ? 'rgba(237,235,230,0.10)' : solid ? (behind ? 'rgba(16,16,16,0.42)' : 'rgba(20,20,20,0.92)') : 'rgba(22,22,22,0.6)',
            },
          ]}
        />
        <LinearGradient
          colors={day ? ['rgba(255,255,255,0.6)', 'rgba(255,255,255,0.05)', 'rgba(255,255,255,0.3)'] : ['rgba(255,255,255,0.15)', 'rgba(255,255,255,0.02)', 'rgba(255,255,255,0.07)']}
          locations={[0, 0.5, 1]}
          start={{ x: 0.1, y: 0 }}
          end={{ x: 0.9, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <View style={[StyleSheet.absoluteFill, { borderRadius: radius, borderWidth: 1, borderColor: day ? 'rgba(10,10,10,0.09)' : 'rgba(255,255,255,0.13)', borderTopColor: day ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.3)' }]} />
      </View>
      {children}
    </View>
  );
}
