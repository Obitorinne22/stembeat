// Pull-to-close for every screen and sheet that slides up (user, 2026-12-25: «сам пальцем смахиваешь,
// и всё», nothing may jump back and close a second time). One value, `y`, drives the whole life of the
// panel: it slides in, sticks to the finger 1:1, and on release either flies on in the same direction
// with the finger's speed or settles back. All on the UI thread, transforms and opacity only.
//
// Screens: routes with `pullScreen` options (app/_layout.tsx) + <PullScreen pull={usePull(...)}>.
// Sheets over a screen: <PullSheet visible onClose>.
import { BlurView } from 'expo-blur';
import { router, useFocusEffect, useNavigation } from 'expo-router';
import { createContext, use, useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ReactElement, type ReactNode, type RefObject } from 'react';
import {
  BackHandler,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView, type GestureType } from 'react-native-gesture-handler';
import Animated, { Easing, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { studio, themed, isLight, scheme } from '@/theme';
import { DOCK_RADIUS } from './DockPanel';
import { logFreeze, note } from '@/lib/crashlog';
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

/** true: a panel drawn only to be seen on its way up (components/PullUp.tsx), not a screen of its own. */
export const PullPreview = createContext(false);

export type Pull = ReturnType<typeof usePull>;

/**
 * `onClosed` runs once the panel has left the screen. With `ask` (a form with unsaved text) a pull
 * settles back and asks instead of closing. `up`: the panel is in its place from the start, the finger
 * has already pulled it up from the mini-player.
 */
export function usePull(onClosed: () => void = goBack, ask?: () => void, up = false) {
  const { height } = useWindowDimensions();
  const placed = use(PullPreview) || up;
  const y = useSharedValue(placed ? 0 : height);
  const from = useSharedValue(0);
  const gone = useSharedValue(false);
  /** Which of the screen's gestures moves the panel now (0 = none), and how far its list is scrolled. */
  const owner = useSharedValue(0);
  const scrolled = useSharedValue(0);
  const free = useSharedValue(true);
  const count = useRef(0);

  const live = useRef({ onClosed, ask });
  useLayoutEffect(() => {
    live.current = { onClosed, ask };
  });
  // A screen that has slid away but is still there lies invisibly over everything and eats every tap
  // (a suspect for «приложение зависло, а музыка играет», 2026-12-25). Write it down and go back once
  // more, so the app does not stay dead.
  const navigation = useNavigation();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const finish = useCallback(() => {
    const closer = live.current.onClosed;
    closer();
    if (closer !== goBack) return;
    note('экран смахнут');
    setTimeout(() => {
      // Gone, or another screen is on top of it now: nothing lies over the app.
      if (!mounted.current || !navigation.isFocused()) return;
      logFreeze(tr('Экран не закрылся после смахивания'));
      goBack();
    }, 1500);
  }, [navigation]);
  const askNow = useCallback(() => live.current.ask?.(), []);
  const asks = !!ask;

  useEffect(() => {
    if (y.get() > 0) y.set(withTiming(0, { duration: 320, easing: Easing.out(Easing.cubic) }));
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

  /**
   * A fresh gesture for each strip: one gesture object cannot sit on two views. `body` is the one on
   * the whole panel: it waits for a longer move, so every slider, knob and wave takes its own drag
   * first, and it leaves the finger to a list that is not at its top.
   */
  const makeGesture = useCallback(
    (body = false): GestureType => {
      const me = ++count.current;
      return Gesture.Pan()
        .activeOffsetY(body ? 12 : 6)
        .failOffsetY(-10)
        .failOffsetX([-18, 18])
        .onBegin(() => {
          if (body) free.set(scrolled.get() <= 1);
        })
        .onStart((e) => {
          if (body && !free.get()) return;
          owner.set(me);
          from.set(e.translationY - Math.max(0, y.get()));
        })
        .onUpdate((e) => {
          if (owner.get() === me && !gone.get()) y.set(Math.max(0, e.translationY - from.get()));
        })
        .onFinalize((e, ok) => {
          if (owner.get() !== me) return;
          owner.set(0);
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
        });
    },
    [asks, askNow, finish, free, from, gone, height, owner, scrolled, y],
  );

  /** The panel is already on its way out (a pull or close started it): do not navigate from it again. */
  const leaving = useCallback(() => gone.get(), [gone]);

  return { y, height, close, makeGesture, scrolled, leaving };
}

const PullContext = createContext<{ body: GestureType; pull: Pull } | null>(null);

/**
 * The panel's whole surface pulls down (user, 2026-12-25: «чтобы удобно одной рукой… большим пальцем
 * смахнул вниз»), not only the strip on top.
 */
function PullBody({ pull, children }: { pull: Pull; children: ReactElement }) {
  const { makeGesture } = pull;
  const body = useMemo(() => makeGesture(true), [makeGesture]);
  const value = useMemo(() => ({ body, pull }), [body, pull]);
  return (
    <PullContext value={value}>
      <GestureDetector gesture={body}>{children}</GestureDetector>
    </PullContext>
  );
}

/**
 * For a drag inside the panel that starts at the first touch (minDistance 0): it must say
 * `.blocksExternalGesture(body)`, else the panel's own pull takes the finger away as it goes down.
 */
export const usePullBody = () => use(PullContext)?.body ?? null;

/** A vertical list inside a panel: at its top a pull down closes the panel, else it just scrolls. */
export function PullScroll({ children, ...props }: Omit<ScrollViewProps, 'onScroll'>) {
  const ctx = use(PullContext);
  const scrolled = ctx?.pull.scrolled;
  const body = ctx?.body;
  const native = useMemo(() => {
    const g = Gesture.Native();
    return body ? g.simultaneousWithExternalGesture(body) : g;
  }, [body]);
  const onScroll = useAnimatedScrollHandler((e) => {
    scrolled?.set(e.contentOffset.y);
  });
  useEffect(() => () => scrolled?.set(0), [scrolled]);
  return (
    <GestureDetector gesture={native}>
      <Animated.ScrollView {...props} onScroll={onScroll} scrollEventThrottle={16} bounces={false} overScrollMode="never">
        {children}
      </Animated.ScrollView>
    </GestureDetector>
  );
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
  body = true,
}: {
  pull: Pull;
  /** false: only the strip pulls (a screen that is one big text field). */
  body?: boolean;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Leave this much of the screen below visible above the panel; a tap there closes. */
  top?: number;
}) {
  const { y, height, close } = pull;
  const preview = use(PullPreview);
  const move = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const dim = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [0, height], [1, 0], 'clamp') }));
  // Only while this screen is on top: a sheet or page over it handles «Back» itself.
  useFocusEffect(
    useCallback(() => {
      if (preview) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        close();
        return true;
      });
      return () => sub.remove();
    }, [close, preview]),
  );
  const panel = (
    <Animated.View accessibilityViewIsModal style={[styles.screen, style, move]}>
      {children}
    </Animated.View>
  );
  if (preview) return panel;
  return (
    <View style={{ flex: 1 }}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.dim, dim]} />
      {top > 0 ? <Pressable accessibilityRole="button" accessibilityLabel={tr('Закрыть')} onPress={close} style={{ height: top }} /> : null}
      {body ? <PullBody pull={pull}>{panel}</PullBody> : panel}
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
  behind,
}: {
  visible: boolean;
  onClose: () => void;
  ask?: () => void;
  /** The top of the sheet: grabber and title, what the finger pulls. */
  strip: (close: () => void) => ReactNode;
  children: (close: () => void) => ReactNode;
  style?: StyleProp<ViewStyle>;
  /** The colours of the screen under it (<Backdrop still>). Android cannot blur another window, so
   * there the sheet is made of them instead of a grey plate. */
  behind?: ReactNode;
}) {
  // Android «Back» slides the sheet away like a swipe does; the animated close lives in SheetBody.
  const backRef = useRef(onClose);
  return (
    <Modal visible={visible} transparent animationType="none" statusBarTranslucent onRequestClose={() => (ask ?? backRef.current)()}>
      {/* A Modal is its own native window: gestures need their own root in it. */}
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SheetBody backRef={backRef} onClose={onClose} ask={ask} strip={strip} style={style} behind={behind}>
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
  behind,
}: {
  backRef: RefObject<() => void>;
  onClose: () => void;
  ask?: () => void;
  strip: (close: () => void) => ReactNode;
  children: (close: () => void) => ReactNode;
  style?: StyleProp<ViewStyle>;
  behind?: ReactNode;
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
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.dimLight, dim]} />
      <Pressable accessibilityLabel={tr('Закрыть')} style={{ flex: 1 }} onPress={ask ?? close} />
      <PullBody pull={pull}>
        <Animated.View accessibilityViewIsModal style={[styles.sheet, style, move]}>
          {Platform.OS === 'android' && behind ? (
            <>
              <View style={[StyleSheet.absoluteFill, { backgroundColor: studio.backgroundBody }]} />
              {behind}
              <View style={[StyleSheet.absoluteFill, { backgroundColor: isLight() ? 'rgba(247,245,241,0.5)' : 'rgba(17,17,17,0.45)' }]} />
            </>
          ) : (
            <BlurView intensity={40} tint={scheme()} style={StyleSheet.absoluteFill} />
          )}
          <PullStrip pull={pull}>{strip(close)}</PullStrip>
          {children(close)}
        </Animated.View>
      </PullBody>
    </KeyboardAvoidingView>
  );
}

const styles = themed(() => StyleSheet.create({
  fill: { flex: 1, justifyContent: 'flex-end' },
  dim: { backgroundColor: `rgba(0,0,0,${isLight() ? 0.35 : 0.6})` },
  dimLight: { backgroundColor: `rgba(0,0,0,${isLight() ? 0.18 : 0.25})` },
  screen: {
    flex: 1,
    overflow: 'hidden',
    backgroundColor: studio.backgroundBody,
    borderTopLeftRadius: DOCK_RADIUS,
    borderTopRightRadius: DOCK_RADIUS,
  },
  sheet: {
    overflow: 'hidden',
    // Frosted glass over what is behind, every sheet the same. Android blurs less, so it is darker there.
    backgroundColor: isLight()
      ? `rgba(247,245,241,${Platform.OS === 'android' ? 0.94 : 0.74})`
      : `rgba(17,17,17,${Platform.OS === 'android' ? 0.9 : 0.62})`,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: studio.outline,
    borderTopLeftRadius: DOCK_RADIUS,
    borderTopRightRadius: DOCK_RADIUS,
  },
}));
