// Processing progress as a ring around the record: a thin track and a glowing arc in the stem colors
// that grows smoothly clockwise from 12 o'clock.
import { useEffect, type ReactNode } from 'react';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';

import { stem } from '@/theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export function ProgressRing({
  size,
  progress,
  failed,
  children,
}: {
  size: number;
  progress: number;
  failed?: boolean;
  children: ReactNode;
}) {
  const stroke = 4;
  const r = size / 2 - stroke * 2;
  const len = 2 * Math.PI * r;
  const p = useSharedValue(0);

  useEffect(() => {
    p.value = withTiming(Math.max(0, Math.min(1, progress)), { duration: 600, easing: Easing.out(Easing.cubic) });
  }, [progress, p]);

  const arcProps = useAnimatedProps(() => ({ strokeDashoffset: len * (1 - p.value) }));

  return (
    <View
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
    >
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Defs>
          <LinearGradient id="ring" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={stem.vocals} />
            <Stop offset="0.35" stopColor={stem.drums} />
            <Stop offset="0.7" stopColor={stem.bass} />
            <Stop offset="1" stopColor={stem.other} />
          </LinearGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="#FFFFFF14" strokeWidth={stroke} fill="none" />
        {/* Soft glow under the arc. */}
        <AnimatedCircle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={failed ? '#FF8FB4' : 'url(#ring)'}
          strokeOpacity={0.25}
          strokeWidth={stroke * 3}
          strokeLinecap="round"
          strokeDasharray={`${len} ${len}`}
          animatedProps={arcProps}
          fill="none"
        />
        <AnimatedCircle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={failed ? '#FF8FB4' : 'url(#ring)'}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${len} ${len}`}
          animatedProps={arcProps}
          fill="none"
        />
      </Svg>
      {children}
    </View>
  );
}
