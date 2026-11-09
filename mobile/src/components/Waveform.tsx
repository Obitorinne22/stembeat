// Waveform with playhead. Tap to seek. Bars are a stand-in until the backend returns real peaks.
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { formatTime } from '@/lib/player';
import { studio, type } from '@/theme';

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
  const bars = useMemo(() => {
    const rnd = seeded(seed);
    return Array.from({ length: BARS }, (_, i) => {
      const env = 0.55 + 0.45 * Math.sin((i / BARS) * Math.PI);
      return Math.max(0.12, env * (0.35 + 0.65 * rnd()));
    });
  }, [seed]);
  const ratio = duration > 0 ? Math.min(1, position / duration) : 0;

  return (
    <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
      <Pressable
        accessibilityRole="adjustable"
        accessibilityLabel="Перемотка"
        accessibilityValue={{ text: `${formatTime(position)} из ${formatTime(duration)}` }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width || 1)}
        onPress={(e) => duration > 0 && onSeek((e.nativeEvent.locationX / width) * duration)}
        style={{ height: 34, flexDirection: 'row', alignItems: 'center', gap: 2 }}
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
            top: -4,
            bottom: -4,
            left: ratio * width,
            width: 2,
            backgroundColor: studio.textStrong,
            shadowColor: '#FFFFFF',
            shadowOpacity: 0.8,
            shadowRadius: 4,
          }}
        />
      </Pressable>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={[type.mono, { fontSize: 10 }]}>{formatTime(position)}</Text>
        <Text style={[type.mono, { fontSize: 10 }]}>{formatTime(duration)}</Text>
      </View>
    </View>
  );
}
