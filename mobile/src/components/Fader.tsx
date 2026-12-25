// Stem fader, Hella Sound style (2026-11-26): the stem is drawn as its own wave, like a lane on a DJ
// console. The part of the wave up to the level is in the stem's color, the rest is dim, and a thin
// paper «stick» marks the level. No glow. Slide with the finger, or tap a point to jump there; the
// lane grows a little while held. Runs on the UI thread.
import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useDerivedValue, withTiming } from 'react-native-reanimated';

import { dock, studio, type, themed, tint as layer } from '@/theme';
import { useReveal } from './reveal';
import { useSlider } from './useSlider';
import { tr } from '@/lib/i18n';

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
  showLevel,
  onLight,
}: {
  /** On a white panel (dock): dark stick, light lane. */
  onLight?: boolean;
  /** Draw the lane as this stem's wave (each stem gets its own); without it, a plain bar. */
  seed?: string;
  value: number;
  color: string;
  disabled?: boolean;
  /** The store: with `onLive`, once when the finger lifts (a store write re-renders every screen). */
  onChange: (v: number) => void;
  /** Called often while dragging, for the sound. */
  onLive?: (v: number) => void;
  accessibilityLabel: string;
  /** Draw the level («64%», «выкл») right of the lane; it follows the finger while dragging. */
  showLevel?: boolean;
}) {
  const [width, setWidth] = useState(0);
  // The level while the finger is on the lane: only this fader re-renders, not the screen.
  const [dragLevel, setDragLevel] = useState<number | null>(null);
  const { v, active, size, gesture } = useSlider({
    value,
    onChange,
    onLive: (x) => {
      onLive?.(x);
      if (showLevel) setDragLevel(x);
    },
    onActive: (a) => {
      if (!a) setDragLevel(null);
    },
    axis: 'x',
    length: width || 1,
    tapToJump: true,
    // With live sound the store waits for the finger to lift; without it (trim, studio FX) the
    // value still goes out a few times a second so the labels above follow.
    commitOnRelease: !!onLive,
  });
  const grow = useDerivedValue(() => withTiming(active.value ? 1 : 0, { duration: 140 }));
  const tint = disabled && dragLevel === null ? studio.textMuted : color;
  const bars = useMemo(() => (seed ? waveBars(seed) : null), [seed]);
  const { outer, inner } = useReveal(v, size);
  // Grow and stick height by scale, not height: layout changes are slow under Fabric (see reveal.ts).
  const laneStyle = useAnimatedStyle(() => ({ transform: [{ scaleY: 1 + (bars ? 6 / 30 : 4 / 6) * grow.value }] }));
  const stickH = bars ? 34 : 20;
  const stickStyle = useAnimatedStyle(() => {
    const x = Math.max(0, Math.min(size.value - STICK_W, v.value * size.value - STICK_W / 2));
    return { transform: [{ translateX: x }, { scaleY: 1 + (6 / stickH) * grow.value }], opacity: v.value > 0.001 ? 1 : 0.5 };
  });
  const dim = useMemo(() => row(bars, bars ? layer(0.18) : onLight ? dock.highlight : layer(0.1)), [bars, onLight]);
  const lit = useMemo(() => row(bars, tint), [bars, tint]);
  const shown = dragLevel ?? value;

  return (
    <>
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
          style={{ flex: 1, height: 40, justifyContent: 'center', opacity: disabled && dragLevel === null ? 0.45 : 1 }}
        >
          <Animated.View pointerEvents="none" style={[styles.lane, { height: bars ? 30 : 6 }, onLight && { backgroundColor: dock.highlight }, laneStyle]}>
            <View style={[styles.bars, !bars && styles.flat]}>{dim}</View>
            <Animated.View style={[styles.fill, outer]}>
              <Animated.View style={[styles.bars, !bars && styles.flat, inner]}>{lit}</Animated.View>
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
                height: stickH,
                marginTop: -stickH / 2,
                borderRadius: STICK_W / 2,
                backgroundColor: onLight ? dock.ink : studio.textStrong,
              },
              stickStyle,
            ]}
          />
        </View>
      </GestureDetector>
      {showLevel ? (
        <Text style={[type.mono, { fontSize: 12, width: 40, textAlign: 'right', color: onLight ? dock.textSecondary : dragLevel !== null ? studio.textStrong : studio.textSecondary }]}>
          {shown < 0.005 ? tr('выкл') : `${Math.round(shown * 100)}%`}
        </Text>
      ) : null}
    </>
  );
}

function row(bars: number[] | null, c: string) {
  return (bars ?? [1]).map((h, i) => (
    <View key={i} style={{ flex: 1, height: `${Math.round(h * 100)}%`, borderRadius: 2, backgroundColor: c }} />
  ));
}

const styles = themed(() => StyleSheet.create({
  // No plate behind the wave: only the wave itself (user, 2026-12-25).
  lane: { borderRadius: 3, overflow: 'hidden', justifyContent: 'center' },
  bars: { position: 'absolute', left: 0, top: 3, bottom: 3, right: 0, flexDirection: 'row', alignItems: 'center', gap: 1.5 },
  flat: { top: 0, bottom: 0, gap: 0 },
  // Full width, slid left so only the level shows; the bars inside slide back by the same amount.
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, right: 0, overflow: 'hidden' },
}));
