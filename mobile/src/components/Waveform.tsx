// Waveform with a playhead you can grab and drag (or tap to jump). Seeks when the finger lifts.
// Bars are a stand-in until the backend returns real peaks.
import { useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { formatTime } from '@/lib/player';
import { studio, type } from '@/theme';
import { useDragValue } from './useDragValue';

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
  const [width, setWidth] = useState(1);
  const widthRef = useRef(1);
  const bars = useMemo(() => {
    const rnd = seeded(seed);
    return Array.from({ length: BARS }, (_, i) => {
      const env = 0.55 + 0.45 * Math.sin((i / BARS) * Math.PI);
      return Math.max(0.12, env * (0.35 + 0.65 * rnd()));
    });
  }, [seed]);
  const { shown: ratio, dragging, handlers } = useDragValue({
    value: duration > 0 ? Math.min(1, position / duration) : 0,
    onChange: (v) => duration > 0 && onSeek(v * duration),
    fromDrag: (start, g) => start + g.dx / widthRef.current,
    fromTap: (e) => e.nativeEvent.locationX / widthRef.current,
    commitOnRelease: true,
  });
  const shownTime = ratio * duration;

  return (
    <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Перемотка"
        accessibilityValue={{ text: `${formatTime(position)} из ${formatTime(duration)}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => onSeek(Math.max(0, position + (e.nativeEvent.actionName === 'increment' ? 10 : -10)))}
        onLayout={(e) => {
          widthRef.current = e.nativeEvent.layout.width || 1;
          setWidth(widthRef.current);
        }}
        {...handlers}
        style={{ height: 40, flexDirection: 'row', alignItems: 'center', gap: 2 }}
      >
        {bars.map((h, i) => (
          <View
            key={i}
            pointerEvents="none"
            style={{
              flex: 1,
              height: Math.round(h * 30),
              borderRadius: 1,
              backgroundColor: i / BARS <= ratio ? studio.textPrimary : '#FFFFFF33',
            }}
          />
        ))}
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: ratio * width - 1,
            width: 2,
            backgroundColor: studio.textStrong,
            shadowColor: '#FFFFFF',
            shadowOpacity: 0.8,
            shadowRadius: 4,
          }}
        />
        {/* Handle to grab: grows while dragging. */}
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: dragging ? -9 : -6,
            left: ratio * width - (dragging ? 9 : 6),
            width: dragging ? 18 : 12,
            height: dragging ? 18 : 12,
            borderRadius: 9,
            backgroundColor: studio.textStrong,
          }}
        />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={[type.mono, { fontSize: 10, color: dragging ? studio.textPrimary : undefined }]}>{formatTime(shownTime)}</Text>
        <Text style={[type.mono, { fontSize: 10 }]}>{formatTime(duration)}</Text>
      </View>
    </View>
  );
}
