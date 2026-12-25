// Pull-to-close for every screen and sheet that slides up (user, 2026-12-25: «сам пальцем смахиваешь,
// и всё», nothing may jump back and close a second time). One value, `y`, drives the whole life of the
// panel: it slides in, sticks to the finger 1:1, and on release either flies on in the same direction
// with the finger's speed or settles back. All on the UI thread, transforms and opacity only.
//
// Screens: routes with `pullScreen` options (app/_layout.tsx) + <PullScreen pull={usePull(...)}>.
// Sheets over a screen: <PullSheet visible onClose>.
import { BlurView } from 'expo-blur';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react';
import {
  BackHandler,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView, type GestureType } from 'react-native-gesture-handler';
import Animated, { Easing, interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { studio } from '@/theme';
import { DOCK_RADIUS } from './DockPanel';
import { tr } from '@/lib/i18n';

/** Settles without a bounce: a panel that overshoots looks broken. */
export const SETTLE = { damping: 34, stiffness: 320, mass: 1, overshootClamping: true } as const;

/** How long the rest of the way takes at the finger's speed (ms). */
export function flyTime(left: number, velocity: number) {
  'worklet';
  return Math.max(120, Math.min(260, (left / Math.max(600, Math.abs(velocity))) * 1000));
}

const goBack = () => {
  if (router.canGoBack()) router.back();
  else router.replace('/');
};

export type Pull = ReturnType<typeof usePull>;

/**
 * `onClosed` runs once the panel has left the screen. With `ask` (a form with unsaved text) a pull
 * settles back and asks instead of closing.
 */
export function usePull(onClosed: () => void = goBack, ask?: () => void) {
  const { height } = useWindowDimensions();
  const y = useSharedValue(height);
  const from = useSharedValue(0);
  const gone = useSharedValue(false);

  const live = useRef({ onClosed, ask });
  useLayoutEffect(() => {
    live.current = { onClosed, ask };
  });
  const finish = useCallback(() => live.current.onClosed(), []);
  const askNow = useCallback(() => live.current.ask?.(), []);
  const asks = !!ask;

  useEffect(() => {
    y.set(withTiming(0, { duration: 320, easing: Easing.out(Easing.cubic) }));
  }, [y]);

  const close = useCallback(() => {
    if (gone.get()) return;
    gone.set(true);
    y.set(
      withTiming(height, { duration: 260, easing: Easing.in(Easing.quad) }, () => {
        scheduleOnRN(finish);
      }),
    );
  }, [finish, gone, height, y]);

  /** A fresh gesture for each strip: one gesture object cannot sit on two views. */
  const makeGesture = useCallback(
    (): GestureType =>
      Gesture.Pan()
        .activeOffsetY(6)
        .failOffsetY(-10)
        .failOffsetX([-18, 18])
        .onStart((e) => {
          from.set(e.translationY - Math.max(0, y.get()));
        })
        .onUpdate((e) => {
          if (!gone.get()) y.set(Math.max(0, e.translationY - from.get()));
        })
        .onFinalize((e, ok) => {
          if (gone.get()) return;
          const at = y.get();
          const out = ok && (e.velocityY > 700 || (at > 110 && e.velocityY > -200));
          if (out && !asks) {
            gone.set(true);
            y.set(
              withTiming(height, { duration: flyTime(height - at, e.velocityY), easing: Easing.out(Easing.quad) }, () => {
                scheduleOnRN(finish);
              }),
            );
            return;
          }
          if (at > 0) y.set(withSpring(0, SETTLE));
          if (out) scheduleOnRN(askNow);
        }),
    [asks, askNow, finish, from, gone, height, y],
  );

  return { y, height, close, makeGesture };
}

/** The part of a panel that can be pulled: the grabber strip, a title, a cover. Taps inside still work. */
export function PullStrip({ pull, children, style }: { pull: Pull; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { makeGesture } = pull;
  const gesture = useMemo(() => makeGesture(), [makeGesture]);
  return (
    <GestureDetector gesture={gesture}>
      <View collapsable={false} style={style}>
        {children}
      </View>
    </GestureDetector>
  );
}

/** Whole-screen panel: the screen below shows through, dimmed, while this one is pulled down. */
export function PullScreen({
  pull,
  children,
  style,
  top = 0,
}: {
  pull: Pull;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Leave this much of the screen below visible above the panel; a tap there closes. */
  top?: number;
}) {
  const { y, height, close } = pull;
  const move = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const dim = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [0, height], [1, 0], 'clamp') }));
  // Only while this screen is on top: a sheet or page over it handles «Back» itself.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        close();
        return true;
      });
      return () => sub.remove();
    }, [close]),
  );
  return (
    <View style={{ flex: 1 }}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.dim, dim]} />
      {top > 0 ? <Pressable accessibilityRole="button" accessibilityLabel={tr('Закрыть')} onPress={close} style={{ height: top }} /> : null}
      <Animated.View accessibilityViewIsModal style={[styles.screen, style, move]}>
        {children}
      </Animated.View>
    </View>
  );
}

/** Bottom sheet over a screen. `children` gets the animated close for its buttons. */
export function PullSheet({
  visible,
  onClose,
  ask,
  strip,
  children,
  style,
  glass,
}: {
  visible: boolean;
  onClose: () => void;
  ask?: () => void;
  /** See-through frosted sheet over what is behind it (the player's queue and devices). */
  glass?: boolean;
  /** The top of the sheet: grabber and title, what the finger pulls. */
  strip: (close: () => void) => ReactNode;
  children: (close: () => void) => ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  // Android «Back» slides the sheet away like a swipe does; the animated close lives in SheetBody.
  const backRef = useRef(onClose);
  return (
    <Modal visible={visible} transparent animationType="none" statusBarTranslucent onRequestClose={() => (ask ?? backRef.current)()}>
      {/* A Modal is its own native window: gestures need their own root in it. */}
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SheetBody backRef={backRef} onClose={onClose} ask={ask} strip={strip} style={style} glass={glass}>
          {children}
        </SheetBody>
      </GestureHandlerRootView>
    </Modal>
  );
}

function SheetBody({
  backRef,
  onClose,
  ask,
  strip,
  children,
  style,
  glass,
}: {
  backRef: RefObject<() => void>;
  onClose: () => void;
  ask?: () => void;
  strip: (close: () => void) => ReactNode;
  children: (close: () => void) => ReactNode;
  style?: StyleProp<ViewStyle>;
  glass?: boolean;
}) {
  const pull = usePull(onClose, ask);
  const { y, height, close } = pull;
  useEffect(() => {
    backRef.current = close;
  }, [backRef, close]);
  const move = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const dim = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [0, height * 0.6], [1, 0], 'clamp') }));
  return (
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.dim, glass && styles.dimLight, dim]} />
      <Pressable accessibilityLabel={tr('Закрыть')} style={{ flex: 1 }} onPress={ask ?? close} />
      <Animated.View accessibilityViewIsModal style={[styles.sheet, glass && styles.glass, style, move]}>
        {glass ? <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} /> : null}
        <PullStrip pull={pull}>{strip(close)}</PullStrip>
        {children(close)}
      </Animated.View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'flex-end' },
  dim: { backgroundColor: 'rgba(0,0,0,0.6)' },
  dimLight: { backgroundColor: 'rgba(0,0,0,0.25)' },
  glass: { backgroundColor: 'rgba(17,17,17,0.62)', borderWidth: StyleSheet.hairlineWidth, borderColor: studio.hairline },
  screen: {
    flex: 1,
    overflow: 'hidden',
    backgroundColor: studio.backgroundBody,
    borderTopLeftRadius: DOCK_RADIUS,
    borderTopRightRadius: DOCK_RADIUS,
  },
  sheet: {
    overflow: 'hidden',
    backgroundColor: studio.backgroundSheet,
    borderTopLeftRadius: DOCK_RADIUS,
    borderTopRightRadius: DOCK_RADIUS,
  },
});
