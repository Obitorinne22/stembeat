// Processing progress as a neon ring in the four stem colors: a dim track, a wide soft glow and a
// bright core arc that grows smoothly clockwise from 12 o'clock. Used big around the record and
// small in the mini-player.
import { useEffect, useId, type ReactNode } from 'react';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';

import { stem } from '@/theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export function ProgressRing({
  size,
  progress,
  failed,
  stroke = 4,
  children,
}: {
  size: number;
  progress: number;
  failed?: boolean;
  stroke?: number;
  children?: ReactNode;
}) {
  const glowW = stroke * 4;
  const r = size / 2 - glowW / 2;
  const len = 2 * Math.PI * r;
  const p = useSharedValue(0);
  const gid = `neon${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

  useEffect(() => {
    p.value = withTiming(Math.max(0, Math.min(1, progress)), { duration: 600, easing: Easing.out(Easing.cubic) });
  }, [progress, p]);

  const arcProps = useAnimatedProps(() => ({ strokeDashoffset: len * (1 - p.value) }));
  const color = failed ? '#FF8FB4' : `url(#${gid})`;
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
        <Defs>
          <LinearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={stem.vocals} />
            <Stop offset="0.35" stopColor={stem.drums} />
            <Stop offset="0.7" stopColor={stem.bass} />
            <Stop offset="1" stopColor={stem.other} />
          </LinearGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="#FFFFFF12" strokeWidth={stroke} fill="none" />
        {/* Neon: wide faint halo, medium glow, bright core with a white-hot centre line. */}
        {layer(glowW, 0.12)}
        {layer(stroke * 2.2, 0.35)}
        {layer(stroke, 1)}
        {!failed && (
          <AnimatedCircle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke="#FFFFFF"
            strokeOpacity={0.55}
            strokeWidth={Math.max(1, stroke * 0.3)}
            strokeLinecap="round"
            strokeDasharray={`${len} ${len}`}
            animatedProps={arcProps}
            fill="none"
          />
        )}
      </Svg>
      {children}
    </View>
  );
}
