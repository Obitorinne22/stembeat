// Seek bar for the «Готовый трек» player (user, 2026-11-28: «вместо палки сделай точки на линии
// звука, кружок небольшой»). The line is a row of dots shaped like the track's sound (bigger dots
// where it is loud), played dots in paper, the rest dim, and a small paper circle marks the position.
// No glow. Drag or tap; it seeks when the finger lifts. Runs on the UI thread (useSlider).
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useDerivedValue, withTiming } from 'react-native-reanimated';

import { studio, themed, tint, isLight } from '@/theme';
import { useReveal } from './reveal';
import { useSlider } from './useSlider';

const THUMB = 14;
const BIG = THUMB + 6;
const PITCH = 7;

/** A fixed «sound line» from a seed: each dot's size follows a loudness-like curve. */
function dotSizes(seed: string, n: number) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const rnd = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
  return Array.from({ length: n }, (_, i) => {
    const a = 0.45 + 0.3 * Math.abs(Math.sin(i / 4.2)) + 0.25 * rnd();
    return 2 + Math.round(Math.min(1, a) * 3);
  });
}

export function SeekBar({
  value,
  seed,
  onLive,
  onChange,
  accessibilityLabel,
  line,
}: {
  value: number;
  seed: string;
  /** A plain solid line instead of the dots (the player, user 2026-12-25: «прямой, без пунктиров»). */
  line?: boolean;
  onLive?: (v: number) => void;
  onChange: (v: number) => void;
  accessibilityLabel: string;
}) {
  const [width, setWidth] = useState(0);
  const { v, active, size, gesture } = useSlider({
    value,
    onChange,
    onLive,
    axis: 'x',
    length: width || 1,
    tapToJump: true,
    commitOnRelease: true,
    follow: 260,
  });
  const n = Math.max(8, Math.floor(width / PITCH));
  const dots = useMemo(() => dotSizes(seed, n), [seed, n]);
  const grow = useDerivedValue(() => withTiming(active.value ? 1 : 0, { duration: 140 }));

  const { outer: fillStyle, inner: fillInner } = useReveal(v, size);
  const thumbStyle = useAnimatedStyle(() => {
    const x = Math.max(0, Math.min(size.value, v.value * size.value)) - BIG / 2;
    return { transform: [{ translateX: x }, { scale: (THUMB + 6 * grow.value) / BIG }] };
  });

  const row = (color: string, style?: object) =>
    line ? (
      <Animated.View style={[styles.row, { width: width || 1 }, style]}>
        <View style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: color }} />
      </Animated.View>
    ) : (
    <Animated.View style={[styles.row, { width: width || 1 }, style]}>
      {dots.map((d, i) => (
        <View key={i} style={{ width: d, height: d, borderRadius: d / 2, backgroundColor: color }} />
      ))}
    </Animated.View>
  );

  return (
    <GestureDetector gesture={gesture}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={accessibilityLabel}
        accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) =>
          onChange(Math.max(0, Math.min(1, value + (e.nativeEvent.actionName === 'increment' ? 0.05 : -0.05))))
        }
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={styles.hit}
      >
        <View pointerEvents="none" style={styles.lane}>
          {row(line ? tint(0.3) : isLight() ? '#C6C2B9' : '#3A3935')}
          <Animated.View style={[styles.fill, fillStyle]}>{row(studio.textPrimary, fillInner)}</Animated.View>
        </View>
        <Animated.View pointerEvents="none" style={[styles.thumb, thumbStyle]} />
      </View>
    </GestureDetector>
  );
}

const styles = themed(() => StyleSheet.create({
  hit: { height: 36, justifyContent: 'center' },
  lane: { height: 10, justifyContent: 'center' },
  row: { position: 'absolute', left: 0, top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, right: 0, overflow: 'hidden' },
  thumb: { position: 'absolute', left: 0, top: '50%', width: BIG, height: BIG, borderRadius: BIG / 2, marginTop: -BIG / 2, backgroundColor: studio.textPrimary },
}));
