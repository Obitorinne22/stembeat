// Animated reveals with transforms only. On the new architecture (Fabric) Reanimated changes width,
// height, margins and top through a full layout commit every frame; while a track played, the
// playhead and the mini-player line did that 60-120 times a second and fought React's own commits,
// so faders and gestures lagged and stuck (user video, 2026-11-28). Transforms and opacity take the
// fast path and never touch layout.
import { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

/**
 * Show the left `v` part (0..1) of a full-width child. Put the returned `outer` style on an
 * absolutely placed, full-width `overflow: hidden` view and `inner` on the child inside it.
 */
export function useReveal(v: SharedValue<number>, size: SharedValue<number>) {
  const outer = useAnimatedStyle(() => ({ transform: [{ translateX: (Math.max(0, Math.min(1, v.value)) - 1) * size.value }] }));
  const inner = useAnimatedStyle(() => ({ transform: [{ translateX: (1 - Math.max(0, Math.min(1, v.value))) * size.value }] }));
  return { outer, inner };
}
