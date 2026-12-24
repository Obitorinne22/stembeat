// Swipe left = next track, swipe right = previous (user asked, 2026-12-24), on the mini-player and
// on the cover of the open player, like Spotify. The content follows the finger, slides out on a
// long enough swipe and comes back in from the other side. Transforms only (see reveal.ts).
import * as Haptics from 'expo-haptics';
import { useEffect, useState, type ReactNode } from 'react';
import { Animated, PanResponder, type StyleProp, type ViewStyle } from 'react-native';

const TRIGGER = 56;

type Live = { onNext: () => void; onPrev: () => void; disabled?: boolean; width: number };

const measured = (live: Live, w: number) => {
  if (w) live.width = w;
};

function makeResponder(x: Animated.Value, live: Live) {
  return PanResponder.create({
    // Capture clearly horizontal moves before the cover / pill's own tap does: a tap stays a tap.
    onMoveShouldSetPanResponderCapture: (_, g) =>
      !live.disabled && Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.8,
    onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (_, g) => x.setValue(g.dx),
    onPanResponderRelease: (_, g) => {
      const go = Math.abs(g.dx) > TRIGGER || (Math.abs(g.vx) > 0.6 && Math.abs(g.dx) > 20);
      if (!go) {
        Animated.spring(x, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start();
        return;
      }
      const dir = g.dx < 0 ? -1 : 1;
      void Haptics.selectionAsync();
      Animated.timing(x, { toValue: dir * live.width, duration: 140, useNativeDriver: true }).start(() => {
        if (dir < 0) live.onNext();
        else live.onPrev();
        x.setValue(-dir * live.width * 0.6);
        Animated.spring(x, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
      });
    },
    onPanResponderTerminate: () => {
      Animated.spring(x, { toValue: 0, useNativeDriver: true }).start();
    },
  });
}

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
  // Made once; `live` carries the latest callbacks and width to the responder.
  const [anim] = useState(() => {
    const x = new Animated.Value(0);
    const live: Live = { onNext, onPrev, disabled, width: 320 };
    return {
      x,
      live,
      responder: makeResponder(x, live),
      opacity: x.interpolate({ inputRange: [-260, 0, 260], outputRange: [0.35, 1, 0.35], extrapolate: 'clamp' }),
    };
  });
  useEffect(() => {
    Object.assign(anim.live, { onNext, onPrev, disabled });
  }, [anim, onNext, onPrev, disabled]);

  return (
    <Animated.View
      {...anim.responder.panHandlers}
      onLayout={(e) => measured(anim.live, e.nativeEvent.layout.width)}
      style={[style, { opacity: anim.opacity, transform: [{ translateX: anim.x }] }]}
    >
      {children}
    </Animated.View>
  );
}
