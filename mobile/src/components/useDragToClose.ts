// Pull-down-to-close for sheets and the console, attached only to their top strip (handle + title),
// so faders and knobs below keep every vertical drag.
import { useLayoutEffect, useRef, useState } from 'react';
import { Animated, PanResponder } from 'react-native';

export function useDragToClose(onClose: () => void, distance = 90) {
  const [y] = useState(() => new Animated.Value(0));
  const close = useRef(onClose);
  useLayoutEffect(() => {
    close.current = onClose;
  });

  // eslint-disable-next-line react-hooks/refs -- refs are read only inside gesture callbacks
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => g.dy > 4,
      onPanResponderMove: (_, g) => y.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > distance || g.vy > 0.9) {
          Animated.timing(y, { toValue: 900, duration: 180, useNativeDriver: true }).start(() => {
            close.current();
            y.setValue(0);
          });
        } else {
          Animated.spring(y, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
        }
      },
      onPanResponderTerminate: () => Animated.spring(y, { toValue: 0, useNativeDriver: true }).start(),
    }),
  );

  return { handlers: pan.panHandlers, style: { transform: [{ translateY: y }] } };
}
