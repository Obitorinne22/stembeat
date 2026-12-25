// The mini-player pulled up unfolds into the full player (user, 2026-12-25: «хватаешься за него и
// тянешь наверх, он разворачивается полностью»). While the finger moves, the real player's panel rides
// over the tabs with its top edge where the capsule was; a flick or a third of the way opens it, less
// settles back. Once it is up, the route itself opens in the same place without its own slide.
//
// The panel is drawn here, not in the route, because a finger cannot reliably carry a screen that opens
// under it. UI thread, transforms and opacity only (see reveal.ts).
import { createContext, use, useCallback, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import Animated, { Easing, interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { flyTime, PullPreview, SETTLE } from './pull';

/** What is in the mini-player: an own track or a post from Сцена. */
export type Playing = 'track' | 'scene';

function now() {
  'worklet';
  return Date.now();
}

const REST = 0;
const HELD = 1;
const RISING = 2;
const FALLING = 3;

type Ctx = {
  /** Top edge of the panel, and where it is with the capsule at rest. */
  y: SharedValue<number>;
  base: SharedValue<number>;
  phase: SharedValue<number>;
  from: SharedValue<number>;
  speed: SharedValue<number>;
  /** The panel is drawn and can fly up. */
  drawn: SharedValue<boolean>;
  show: (what: Playing) => void;
  hide: () => void;
  opened: () => void;
};
const PullUpContext = createContext<Ctx | null>(null);

/** Around the tabs. `panel` draws the full player of what plays, `open` goes to its route. */
export function PullUp({ children, panel, open }: {
  children: ReactNode;
  panel: (what: Playing) => ReactNode;
  open: (what: Playing) => void;
}) {
  const { height } = useWindowDimensions();
  const y = useSharedValue(height);
  const base = useSharedValue(height);
  const phase = useSharedValue(REST);
  const from = useSharedValue(0);
  const speed = useSharedValue(0);
  const drawn = useSharedValue(false);
  const [what, setWhat] = useState<Playing | null>(null);

  const hide = useCallback(() => {
    // Caught again on its way down: it stays.
    if (phase.get() !== REST) return;
    drawn.set(false);
    setWhat(null);
  }, [drawn, phase]);
  const opened = useCallback(() => {
    if (what) open(what);
    // The route needs a moment to be on the screen; until then its double stays.
    setTimeout(() => {
      phase.set(REST);
      y.set(base.get());
      hide();
    }, 350);
  }, [base, hide, open, phase, what, y]);
  const value = useMemo(
    () => ({ y, base, phase, from, speed, drawn, show: setWhat, hide, opened }),
    [y, base, phase, from, speed, drawn, hide, opened],
  );

  const move = useAnimatedStyle(() => ({
    // Never quite 0: Apple's glass inside would not come back.
    opacity: interpolate(base.value - y.value, [0, 70], [0.02, 1], 'clamp'),
    transform: [{ translateY: y.value }],
  }));
  const dim = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [0, Math.max(1, base.value)], [0.6, 0], 'clamp') }));

  return (
    <PullUpContext value={value}>
      <View style={{ flex: 1 }}>
        {children}
        {what ? (
          <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
            <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#000000' }, dim]} />
            <Animated.View style={[StyleSheet.absoluteFill, move]}>
              <PullPreview value>
                <Drawn>{panel(what)}</Drawn>
              </PullPreview>
            </Animated.View>
          </View>
        ) : null}
      </View>
    </PullUpContext>
  );
}

/** Tells the gesture that the panel is there; a flick that ended before that flies up only now. */
function Drawn({ children }: { children: ReactNode }) {
  const { drawn, phase, y, speed, opened } = use(PullUpContext)!;
  useLayoutEffect(() => {
    drawn.set(true);
    if (phase.get() === RISING) rise(y, speed.get(), opened);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return children;
}

function rise(y: SharedValue<number>, velocity: number, opened: () => void) {
  'worklet';
  y.set(
    withTiming(0, { duration: flyTime(y.get(), velocity), easing: Easing.out(Easing.quad) }, () => {
      scheduleOnRN(opened);
    }),
  );
}

/** The mini-player's side: the gesture for its capsule and the style that moves it with the finger. */
export function usePullUp(what: Playing) {
  const ctx = use(PullUpContext)!;
  const { y, base, phase, from, speed, drawn, show, hide, opened } = ctx;
  const since = useSharedValue(0);
  const gesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY(-8)
        .failOffsetY(12)
        .failOffsetX([-14, 14])
        .onBegin((e) => {
          since.set(now());
          if (phase.get() !== REST) return;
          base.set(e.absoluteY - e.y);
          y.set(e.absoluteY - e.y);
        })
        .onStart((e) => {
          if (phase.get() === RISING) return;
          // Caught on its way down: goes on from there. Else the panel joins the finger at once, a quick
          // flick has already gone far by now.
          from.set(phase.get() === FALLING ? e.translationY - (y.get() - base.get()) : -8);
          phase.set(HELD);
          y.set(y.get());
          scheduleOnRN(show, what);
        })
        .onUpdate((e) => {
          if (phase.get() === HELD) y.set(Math.max(0, Math.min(base.get(), base.get() + e.translationY - from.get())));
        })
        .onFinalize((e, ok) => {
          if (phase.get() !== HELD) return;
          const up = base.get() - y.get();
          // The last speed alone misses short flicks (few touches to measure), so the whole move counts too.
          const whole = (e.translationY / Math.max(1, now() - since.get())) * 1000;
          const flick = up > 12 && e.velocityY <= 0 && (e.velocityY < -400 || whole < -230);
          if (ok && (flick || (up > base.get() * 0.33 && e.velocityY < 300))) {
            phase.set(RISING);
            speed.set(e.velocityY);
            if (drawn.get()) rise(y, e.velocityY, opened);
            return;
          }
          phase.set(FALLING);
          y.set(
            withSpring(base.get(), SETTLE, (done) => {
              if (!done) return;
              phase.set(REST);
              scheduleOnRN(hide);
            }),
          );
        }),
    [base, drawn, from, hide, opened, phase, show, since, speed, what, y],
  );
  // The capsule goes along under the panel that covers it.
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: phase.value === REST ? 0 : y.value - base.value }] }));
  return { gesture, style };
}
