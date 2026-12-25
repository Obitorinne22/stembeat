// Waveform with a playhead you can grab and drag (or tap to jump). Seeks when the finger lifts.
// Bars are a stand-in until the backend returns real peaks.
import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useDerivedValue, withTiming } from 'react-native-reanimated';

import { formatTime } from '@/lib/player';
import { studio, type, themed, tint } from '@/theme';
import { useReveal } from './reveal';
import { useSlider } from './useSlider';
import { tr } from '@/lib/i18n';

const KNOB = 18;

const BARS = 48;

function seeded(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

export function Waveform({
  seed,
  position,
  duration,
  onSeek,
}: {
  seed: string;
  position: number;
  duration: number;
  onSeek: (sec: number) => void;
}) {
  const [width, setWidth] = useState(0);
  const [dragTime, setDragTime] = useState<number | null>(null);
  const bars = useMemo(() => {
    const rnd = seeded(seed);
    return Array.from({ length: BARS }, (_, i) => {
      const env = 0.55 + 0.45 * Math.sin((i / BARS) * Math.PI);
      return Math.max(0.12, env * (0.35 + 0.65 * rnd()));
    });
  }, [seed]);
  const { v, active, size, gesture } = useSlider({
    value: duration > 0 ? Math.min(1, position / duration) : 0,
    onChange: (x) => duration > 0 && onSeek(x * duration),
    axis: 'x',
    length: width || 1,
    tapToJump: true,
    commitOnRelease: true,
    // Position arrives 4×/s: glide between updates so the playhead moves every frame.
    follow: 260,
    onLive: (x) => setDragTime(x * duration),
    onActive: (a) => setDragTime(a ? v.value * duration : null),
  });
  const grow = useDerivedValue(() => withTiming(active.value ? 1 : 0, { duration: 140 }));

  const { outer: playedStyle, inner: playedInner } = useReveal(v, size);
  const headStyle = useAnimatedStyle(() => ({ transform: [{ translateX: v.value * size.value - 1 }] }));
  // Fixed 18 px knob scaled down to 12 at rest: no width/height animation (see reveal.ts).
  const knobStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: v.value * size.value - KNOB / 2 }, { scale: (12 + 6 * grow.value) / KNOB }],
  }));

  const row = (color: string) =>
    bars.map((h, i) => (
      <View key={i} style={{ flex: 1, height: Math.round(h * 30), borderRadius: 1, backgroundColor: color }} />
    ));

  return (
    <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
      <GestureDetector gesture={gesture}>
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={tr('Перемотка')}
          accessibilityValue={{ text: tr('{0} из {1}', { 0: formatTime(position), 1: formatTime(duration) }) }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => onSeek(Math.max(0, position + (e.nativeEvent.actionName === 'increment' ? 10 : -10)))}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          style={{ height: 40, justifyContent: 'center' }}
        >
          <View pointerEvents="none" style={styles.bars}>
            {row(tint(0.2))}
          </View>
          {/* Played part: the same bars in white, revealed up to the playhead on the UI thread. */}
          <Animated.View pointerEvents="none" style={[styles.played, playedStyle]}>
            <Animated.View style={[styles.bars, { width }, playedInner]}>{row(studio.textPrimary)}</Animated.View>
          </Animated.View>
          <Animated.View pointerEvents="none" style={[styles.head, headStyle]} />
          <Animated.View pointerEvents="none" style={[styles.knob, knobStyle]} />
        </View>
      </GestureDetector>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={[type.mono, { fontSize: 10, color: dragTime !== null ? studio.textPrimary : studio.textSecondary }]}>
          {formatTime(dragTime ?? position)}
        </Text>
        <Text style={[type.mono, { fontSize: 10 }]}>{formatTime(duration)}</Text>
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  bars: { height: 40, flexDirection: 'row', alignItems: 'center', gap: 2 },
  played: { position: 'absolute', left: 0, top: 0, bottom: 0, right: 0, overflow: 'hidden' },
  head: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 2,
    backgroundColor: studio.textStrong,
  },
  knob: { position: 'absolute', left: 0, top: -KNOB / 2, width: KNOB, height: KNOB, borderRadius: KNOB / 2, backgroundColor: studio.textStrong },
}));
