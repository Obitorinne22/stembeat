// Art of a track without a cover (user, 2026-12-31: «поменяй везде логотип»): the bess music «bm» on
// black, white b and red m, like every empty cover (black in both themes; the colour is only around
// it). While the track plays the mark swells a little on each beat. The name DotMask stays so the
// screens that draw it did not have to change.
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion } from 'react-native-reanimated';

import { useBeatPulse } from '@/lib/beat';
import { tr } from '@/lib/i18n';
import { night } from '@/theme';
import { BM_WHITE } from '@/lib/bmLogo';
import { BmMark } from './BmLogo';

export const DotMask = memo(function DotMask({
  width,
  height,
  playing,
  beatBpm,
  beatOffset,
}: {
  width: number;
  height: number;
  playing: boolean;
  /** Kept for callers; the mark has no mouth meter any more. */
  bpm?: number | null;
  /** The track's own BPM and first-beat offset, for the beat clock on the media position. */
  beatBpm?: number | null;
  beatOffset?: number | null;
}) {
  const reduce = useReducedMotion();
  const live = playing && !reduce;
  const pulse = useBeatPulse(beatBpm, beatOffset, live);
  const mark = Math.min(width, height) * 0.46;
  const style = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.05 * Math.min(1, pulse.value) }] }));
  return (
    <View
      style={[styles.box, { width, height }]}
      pointerEvents="none"
      accessible
      accessibilityRole="image"
      accessibilityLabel={tr('Логотип bess music')}
    >
      <Animated.View style={style}>
        <BmMark width={mark} color={BM_WHITE} style={{ marginLeft: mark * 0.03 }} />
      </Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  box: { backgroundColor: night.backgroundBody, alignItems: 'center', justifyContent: 'center' },
});
