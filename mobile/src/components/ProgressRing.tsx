// Processing progress ring, Hella Sound style (2026-11-26): no neon. A paper arc over a faint track,
// growing clockwise from 12 o'clock (red if the split failed). Used small in the mini-player.
import { useEffect, type ReactNode } from 'react';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { studio } from '@/theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export function ProgressRing({
  size,
  progress,
  failed,
  stroke = 4,
  color: tint,
  children,
}: {
  size: number;
  progress: number;
  failed?: boolean;
  stroke?: number;
  /** Arc colour (default paper; ink on the white dock). */
  color?: string;
  children?: ReactNode;
}) {
  const r = size / 2 - stroke;
  const len = 2 * Math.PI * r;
  const p = useSharedValue(0);

  useEffect(() => {
    p.value = withTiming(Math.max(0, Math.min(1, progress)), { duration: 600, easing: Easing.out(Easing.cubic) });
  }, [progress, p]);

  const arcProps = useAnimatedProps(() => ({ strokeDashoffset: len * (1 - p.value) }));
  const color = failed ? studio.red : (tint ?? studio.textPrimary);
  const layer = (width: number, opacity: number) => (
    <AnimatedCircle
      cx={size / 2}
      cy={size / 2}
      r={r}
      stroke={color}
      strokeOpacity={opacity}
      strokeWidth={width}
      strokeLinecap="round"
      strokeDasharray={`${len} ${len}`}
      animatedProps={arcProps}
      fill="none"
    />
  );

  return (
    <View
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
    >
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={tint ?? studio.textPrimary} strokeOpacity={0.14} strokeWidth={stroke} fill="none" />
        {layer(stroke, 1)}
      </Svg>
      {children}
    </View>
  );
}
