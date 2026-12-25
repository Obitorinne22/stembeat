// The Hella Sound splitting screen (concept, 2026-11-26): one white wave of the song; a progress line
// runs over it left to right and everything it has passed falls apart into four colored waves
// (vocals, drums, bass, other). At 100% the whole song is laid out as stems.
import { memo, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Rect } from 'react-native-svg';

import { stem, STEM_ORDER, studio } from '@/theme';

function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

export const SplitWave = memo(function SplitWave({
  progress,
  height,
  seed = 'track',
  failed,
}: {
  progress: number;
  height: number;
  seed?: string;
  failed?: boolean;
}) {
  const [W, setW] = useState(0);
  const H = height;
  const amp = H * 0.58;
  const spread = H * 0.085;

  const bars = useMemo(() => {
    let h = 7;
    for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 2147483646;
    const q = rng(h + 31);
    const n = Math.max(0, Math.floor((W - 4) / 7));
    return Array.from({ length: n }, (_, i) => (0.25 + 0.75 * Math.abs(Math.sin(i / 5.3)) * (0.5 + 0.5 * q())) * amp);
  }, [W, amp, seed]);

  const cut = useSharedValue(0);
  useEffect(() => {
    cut.value = withTiming(Math.max(0, Math.min(1, progress)) * W, { duration: 600, easing: Easing.out(Easing.quad) });
  }, [progress, W, cut]);
  // The passed part is uncovered by sliding a full-width window in from the left (its content slides
  // the other way, so it stands still): transforms only. Animating `width` re-laid out the screen on
  // every frame, and this screen is open the whole time a track is split.
  const clip = useAnimatedStyle(() => ({ transform: [{ translateX: cut.value - W }] }));
  const hold = useAnimatedStyle(() => ({ transform: [{ translateX: W - cut.value }] }));
  const line = useAnimatedStyle(() => ({
    transform: [{ translateX: cut.value - 1 }],
    opacity: cut.value <= 2 || cut.value >= W - 2 ? 0 : 0.85,
  }));

  const dys = [-1.5, -0.5, 0.5, 1.5].map((v) => v * spread);
  return (
    <View
      style={{ height: H, alignSelf: 'stretch' }}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
    >
      {W > 0 && (
        <>
          <Svg width={W} height={H} style={{ position: 'absolute' }}>
            {bars.map((a, i) => (
              <Rect
                key={i}
                x={2 + i * 7}
                y={H / 2 - a / 2}
                width={4}
                height={a}
                rx={2}
                fill={failed ? studio.textMuted : studio.textPrimary}
              />
            ))}
          </Svg>
          <Animated.View
            style={[{ position: 'absolute', left: 0, top: 0, bottom: 0, width: W, overflow: 'hidden' }, clip]}
          >
            <Animated.View style={[{ width: W, height: H, backgroundColor: studio.backgroundBody }, hold]}>
            <Svg width={W} height={H}>
              {bars.map((a, i) => {
                const y0 = H / 2 - a / 2;
                const seg = a / 4;
                return STEM_ORDER.map((s, k) => (
                  <Rect
                    key={`${i}${s}`}
                    x={2 + i * 7}
                    y={y0 + k * seg + dys[k]}
                    width={4}
                    height={Math.max(1, seg - 1.5)}
                    fill={stem[s]}
                  />
                ));
              })}
            </Svg>
            </Animated.View>
          </Animated.View>
          <Animated.View
            pointerEvents="none"
            style={[{ position: 'absolute', left: 0, top: H * 0.04, bottom: H * 0.04, width: 2, backgroundColor: studio.textPrimary }, line]}
          />
        </>
      )}
    </View>
  );
});
