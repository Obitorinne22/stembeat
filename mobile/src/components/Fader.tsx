// Stem fader, Hella Sound style (2026-11-26): the stem is drawn as its own wave, like a lane on a DJ
// console. The part of the wave up to the level is in the stem's color, the rest is dim, and a thin
// paper «stick» marks the level. No glow. Slide with the finger, or tap a point to jump there; the
// lane grows a little while held. Runs on the UI thread.
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useDerivedValue, withTiming } from 'react-native-reanimated';

import { studio } from '@/theme';
import { useSlider } from './useSlider';

const STICK_W = 3;
const BARS = 44;

/** A stem-like wave from a seed: fixed per stem, so each lane keeps its own shape. */
function waveBars(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const rnd = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
  const kind = seed.includes('drums') ? 1 : seed.includes('bass') ? 2 : seed.includes('vocals') ? 3 : 0;
  return Array.from({ length: BARS }, (_, i) => {
    const r = rnd();
    const a =
      kind === 1 ? (i % 8 === 0 ? 0.95 : i % 4 === 0 ? 0.65 : 0.18 + 0.2 * r)
      : kind === 2 ? 0.45 + 0.25 * Math.sin(i / 3) + 0.15 * r
      : kind === 3 ? (i % 20 < 13 ? 0.35 + 0.6 * r : 0.08 * r + 0.06)
      : 0.3 + 0.35 * Math.abs(Math.sin(i / 5)) + 0.25 * r;
    return Math.max(0.08, Math.min(1, a));
  });
}

export function Fader({
  value,
  color,
  disabled,
  onChange,
  onLive,
  accessibilityLabel,
  seed,
}: {
  /** Draw the lane as this stem's wave (each stem gets its own); without it, a plain bar. */
  seed?: string;
  value: number;
  color: string;
  disabled?: boolean;
  onChange: (v: number) => void;
  /** Called often while dragging, for the sound; `onChange` (the store) is called less often. */
  onLive?: (v: number) => void;
  accessibilityLabel: string;
}) {
  const [width, setWidth] = useState(0);
  const { v, active, size, gesture } = useSlider({ value, onChange, onLive, axis: 'x', length: width || 1, tapToJump: true });
  const grow = useDerivedValue(() => withTiming(active.value ? 1 : 0, { duration: 140 }));
  const tint = disabled ? studio.textMuted : color;
  const bars = useMemo(() => (seed ? waveBars(seed) : null), [seed]);
  const laneStyle = useAnimatedStyle(() => (bars ? { height: 30 + 6 * grow.value } : { height: 6 + 4 * grow.value }));
  const fillStyle = useAnimatedStyle(() => ({ width: v.value * size.value }));
  const stickStyle = useAnimatedStyle(() => {
    const h = (bars ? 34 : 20) + 6 * grow.value;
    const x = Math.max(0, Math.min(size.value - STICK_W, v.value * size.value - STICK_W / 2));
    return { height: h, marginTop: -h / 2, transform: [{ translateX: x }], opacity: v.value > 0.001 ? 1 : 0.5 };
  });
  const row = (c: string) =>
    (bars ?? [1]).map((h, i) => <View key={i} style={{ flex: 1, height: `${Math.round(h * 100)}%`, borderRadius: 1, backgroundColor: c }} />);

  return (
    <GestureDetector gesture={gesture}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={accessibilityLabel}
        accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100), text: `${Math.round(value * 100)}%` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) =>
          onChange(Math.max(0, Math.min(1, value + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1))))
        }
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={{ flex: 1, height: 40, justifyContent: 'center', opacity: disabled ? 0.45 : 1 }}
      >
        <Animated.View pointerEvents="none" style={[styles.lane, laneStyle]}>
          <View style={[styles.bars, !bars && styles.flat]}>{row(bars ? '#2E2D2A' : '#EDEBE61A')}</View>
          <Animated.View style={[styles.fill, fillStyle]}>
            <View style={[styles.bars, !bars && styles.flat, { width: width || 1 }]}>{row(tint)}</View>
          </Animated.View>
        </Animated.View>
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              left: 0,
              top: '50%',
              width: STICK_W,
              borderRadius: 1,
              backgroundColor: studio.textStrong,
            },
            stickStyle,
          ]}
        />
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  lane: { backgroundColor: '#121212', borderRadius: 4, overflow: 'hidden', justifyContent: 'center' },
  bars: { position: 'absolute', left: 0, top: 3, bottom: 3, right: 0, flexDirection: 'row', alignItems: 'center', gap: 1.5 },
  flat: { top: 0, bottom: 0, gap: 0 },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, overflow: 'hidden' },
});
