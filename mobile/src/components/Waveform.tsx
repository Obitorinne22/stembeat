// Waveform with a playhead you can grab and drag (or tap to jump). Seeks when the finger lifts.
// Bars are a stand-in until the backend returns real peaks.
import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useDerivedValue, withTiming } from 'react-native-reanimated';

import { formatTime } from '@/lib/player';
import { studio, type } from '@/theme';
import { useSlider } from './useSlider';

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

  const playedStyle = useAnimatedStyle(() => ({ width: v.value * size.value }));
  const headStyle = useAnimatedStyle(() => ({ transform: [{ translateX: v.value * size.value - 1 }] }));
  const knobStyle = useAnimatedStyle(() => {
    const d = 12 + 6 * grow.value;
    return {
      width: d,
      height: d,
      borderRadius: d / 2,
      top: -d / 2,
      transform: [{ translateX: v.value * size.value - d / 2 }],
    };
  });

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
          accessibilityLabel="Перемотка"
          accessibilityValue={{ text: `${formatTime(position)} из ${formatTime(duration)}` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => onSeek(Math.max(0, position + (e.nativeEvent.actionName === 'increment' ? 10 : -10)))}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          style={{ height: 40, justifyContent: 'center' }}
        >
          <View pointerEvents="none" style={styles.bars}>
            {row('#FFFFFF33')}
          </View>
          {/* Played part: the same bars in white, revealed up to the playhead on the UI thread. */}
          <Animated.View pointerEvents="none" style={[styles.played, playedStyle]}>
            <View style={[styles.bars, { width }]}>{row(studio.textPrimary)}</View>
          </Animated.View>
          <Animated.View pointerEvents="none" style={[styles.head, headStyle]} />
          <Animated.View pointerEvents="none" style={[styles.knob, knobStyle]} />
        </View>
      </GestureDetector>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={[type.mono, { fontSize: 10, color: dragTime !== null ? studio.textPrimary : undefined }]}>
          {formatTime(dragTime ?? position)}
        </Text>
        <Text style={[type.mono, { fontSize: 10 }]}>{formatTime(duration)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bars: { height: 40, flexDirection: 'row', alignItems: 'center', gap: 2 },
  played: { position: 'absolute', left: 0, top: 0, bottom: 0, overflow: 'hidden' },
  head: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 2,
    backgroundColor: studio.textStrong,
    shadowColor: '#FFFFFF',
    shadowOpacity: 0.8,
    shadowRadius: 4,
  },
  knob: { position: 'absolute', left: 0, backgroundColor: studio.textStrong },
});
