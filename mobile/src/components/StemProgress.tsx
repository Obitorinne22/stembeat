// Processing screen: each stem as its own little track scale (bars in the stem's color) that fills
// left to right while the song is split, instead of plain dots (user asked, 2026-11-23).
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { stem, STEM_LABEL, STEM_ORDER, studio, type, type StemId, themed } from '@/theme';
import { tr } from '@/lib/i18n';

const BARS = 40;

/** Each stem gets its own shape: vocals swell in phrases, drums spike, bass is steady and low. */
function shape(s: StemId) {
  return Array.from({ length: BARS }, (_, i) => {
    const t = i / BARS;
    const n = Math.abs(Math.sin(i * 12.9898 + s.length * 78.233) * 43758.5453) % 1;
    switch (s) {
      case 'vocals':
        return 0.25 + 0.7 * Math.abs(Math.sin(t * Math.PI * 3)) * (0.6 + 0.4 * n);
      case 'drums':
        return i % 4 === 0 ? 0.9 + 0.1 * n : i % 2 === 0 ? 0.45 + 0.2 * n : 0.2 + 0.15 * n;
      case 'bass':
        return 0.35 + 0.25 * Math.sin(t * Math.PI * 6) ** 2 + 0.1 * n;
      default:
        return 0.2 + 0.6 * n;
    }
  });
}

function StemLane({ id, fill, state }: { id: StemId; fill: number; state: 'done' | 'running' | 'queued' }) {
  const color = stem[id];
  const bars = useMemo(() => shape(id), [id]);
  const [width, setWidth] = useState(0);
  const x = useSharedValue(fill);
  const pulse = useSharedValue(0);

  useEffect(() => {
    x.set(withTiming(fill, { duration: 600, easing: Easing.out(Easing.cubic) }));
  }, [fill, x]);
  useEffect(() => {
    if (state === 'running') pulse.set(withRepeat(withTiming(1, { duration: 900 }), -1, true));
    else {
      cancelAnimation(pulse);
      pulse.set(withTiming(0, { duration: 200 }));
    }
  }, [state, pulse]);

  const filled = useAnimatedStyle(() => ({ width: x.value * width }));
  // The leading edge of the fill glows and breathes while this stem is being worked on.
  const edge = useAnimatedStyle(() => ({
    opacity: 0.35 + 0.65 * pulse.value,
    transform: [{ translateX: x.value * width - 1 }],
  }));

  const row = (c: string) =>
    bars.map((h, i) => <View key={i} style={{ flex: 1, height: Math.round(h * 22), borderRadius: 1, backgroundColor: c }} />);

  const pct = Math.round(fill * 100);
  return (
    <View style={styles.lane}>
      <View style={styles.head}>
        <View style={[styles.swatch, { backgroundColor: state === 'queued' ? 'transparent' : color, borderColor: color }]} />
        <Text style={[type.bodyStrong, { flex: 1, color: state === 'queued' ? studio.textSecondary : studio.textPrimary }]}>
          {STEM_LABEL[id]}
        </Text>
        <Text style={[type.mono, state === 'done' && { color }]}>
          {state === 'done' ? tr('готово') : state === 'running' ? `${pct}%` : tr('в очереди')}
        </Text>
      </View>
      <View style={styles.scale} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <View style={styles.bars}>{row(`${color}2E`)}</View>
        <Animated.View style={[styles.filled, filled]}>
          <View style={[styles.bars, { width }]}>{row(color)}</View>
        </Animated.View>
        {state !== 'done' && fill > 0 && (
          <Animated.View
            style={[styles.edge, { backgroundColor: color, shadowColor: color }, edge]}
          />
        )}
      </View>
    </View>
  );
}

export function StemProgress({
  progress,
  ready,
  failed,
  running,
}: {
  progress: number;
  ready: StemId[];
  failed: boolean;
  running: boolean;
}) {
  const done = new Set(ready);
  return (
    <View style={{ gap: 14 }}>
      {STEM_ORDER.map((s, i) => {
        // The splitter makes all four at once: the lanes fill together, each a touch behind the one
        // above, so it reads as four tracks being drawn rather than one bar copied four times.
        const fill = done.has(s) ? 1 : Math.max(0, Math.min(0.98, progress * 1.08 - i * 0.04));
        const state = done.has(s) ? 'done' : running && !failed ? 'running' : 'queued';
        return <StemLane key={s} id={s} fill={fill} state={state} />;
      })}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  lane: { gap: 6 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  swatch: { width: 10, height: 10, borderRadius: 3, borderWidth: 1.5 },
  scale: { height: 24, justifyContent: 'center' },
  bars: { height: 24, flexDirection: 'row', alignItems: 'center', gap: 2 },
  filled: { position: 'absolute', left: 0, top: 0, bottom: 0, overflow: 'hidden' },
  edge: {
    position: 'absolute',
    left: 0,
    top: -2,
    bottom: -2,
    width: 2,
    borderRadius: 1,
    shadowOpacity: 0.9,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
  },
}));
