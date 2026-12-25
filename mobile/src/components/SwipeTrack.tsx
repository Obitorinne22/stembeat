// Swipe left = next track, swipe right = previous (user asked, 2026-12-24), on the mini-player and
// on the cover of the open player, like Spotify. The content sticks to the finger, flies out with the
// finger's speed and the next track comes in from the other side. It waits invisible while the track
// changes, so the old cover never flashes back (user, 2026-12-25: «свайпы коряво работают»).
// UI thread, transforms and opacity only (see reveal.ts).
import * as Haptics from 'expo-haptics';
import { useCallback, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { flyTime, SETTLE } from './pull';

const TRIGGER = 64;

export function SwipeTrack({
  children,
  onNext,
  onPrev,
  style,
  disabled,
}: {
  children: ReactNode;
  onNext: () => void;
  onPrev: () => void;
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
}) {
  const x = useSharedValue(0);
  const from = useSharedValue(0);
  const width = useSharedValue(320);
  const busy = useSharedValue(false);

  const live = useRef({ onNext, onPrev });
  useLayoutEffect(() => {
    live.current = { onNext, onPrev };
  });

  const change = useCallback(
    (dir: number) => {
      void Haptics.selectionAsync().catch(() => {});
      if (dir < 0) live.current.onNext();
      else live.current.onPrev();
      // Two frames for React to draw the new track off screen, then it slides in.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          x.set(-dir * width.get() * 0.5);
          x.set(withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) }));
          busy.set(false);
        }),
      );
    },
    [busy, width, x],
  );

  // The callbacks run when the finger moves, not during render (same lint false positive as in useSlider).
  /* eslint-disable react-hooks/refs */
  const pan = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!disabled)
        .activeOffsetX([-10, 10])
        .failOffsetY([-14, 14])
        .onStart((e) => {
          from.set(e.translationX);
        })
        .onUpdate((e) => {
          if (!busy.get()) x.set(e.translationX - from.get());
        })
        .onFinalize((e, ok) => {
          if (busy.get()) return;
          const at = x.get();
          const flick = Math.abs(e.velocityX) > 600 && Math.sign(e.velocityX) === Math.sign(at);
          if (!ok || !(Math.abs(at) > TRIGGER || flick)) {
            if (at !== 0) x.set(withSpring(0, SETTLE));
            return;
          }
          const dir = at < 0 ? -1 : 1;
          busy.set(true);
          x.set(
            withTiming(
              dir * width.get(),
              { duration: Math.min(180, flyTime(width.get() - Math.abs(at), e.velocityX)), easing: Easing.out(Easing.quad) },
              () => scheduleOnRN(change, dir),
            ),
          );
        }),
    [busy, change, disabled, from, width, x],
  );
  /* eslint-enable react-hooks/refs */

  const move = useAnimatedStyle(() => ({
    opacity: interpolate(Math.abs(x.value), [0, width.value * 0.9], [1, 0], 'clamp'),
    transform: [{ translateX: x.value }],
  }));

  return (
    <GestureDetector gesture={pan}>
      <Animated.View onLayout={(e) => width.set(e.nativeEvent.layout.width || 320)} style={[style, move]}>
        {children}
      </Animated.View>
    </GestureDetector>
  );
}
