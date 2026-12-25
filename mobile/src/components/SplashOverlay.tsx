// Launch screen from the concept: the mask with its jack, the HELLA SOUND wordmark and five red balls
// hopping out of step. It picks up where the native splash (same mask and wordmark) leaves off, stays
// for a short moment while the app settles, then fades away. Reduce Motion: no hopping, quick fade.
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeOut,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { brandRed, studio, themed } from '@/theme';
import { Mask } from './Mask';
import { Wordmark } from './Wordmark';
import { tr } from '@/lib/i18n';

const SHOW_MS = 1300;
/** Once per start: a new language or theme draws the root again, which is not a launch. */
let launched = false;

function Ball({ run }: { run: boolean }) {
  const y = useSharedValue(0);
  useEffect(() => {
    if (!run) return;
    let alive = true;
    let t: ReturnType<typeof setTimeout>;
    const hop = () => {
      if (!alive) return;
      const up = 120 + Math.random() * 160;
      y.value = withSequence(
        withTiming(-(4 + Math.random() * 24), { duration: up, easing: Easing.out(Easing.quad) }),
        withTiming(0, { duration: up, easing: Easing.in(Easing.quad) }),
      );
      t = setTimeout(hop, up * 2 + 60 + Math.random() * 320);
    };
    t = setTimeout(hop, Math.random() * 400);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [run, y]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return <Animated.View style={[styles.ball, style]} />;
}

export function SplashOverlay() {
  const reduce = useReducedMotion();
  const [show, setShow] = useState(!launched);
  useEffect(() => {
    launched = true;
    const t = setTimeout(() => setShow(false), reduce ? 400 : SHOW_MS);
    return () => clearTimeout(t);
  }, [reduce]);
  if (!show) return null;
  return (
    <Animated.View exiting={FadeOut.duration(300)} style={styles.root} accessibilityLabel={tr('Hella Sound загружается')}>
      <Mask width={190} live={!reduce} />
      <Wordmark size={44} />
      <View style={styles.dots}>
        {[0, 1, 2, 3, 4].map((i) => (
          <Ball key={i} run={!reduce} />
        ))}
      </View>
    </Animated.View>
  );
}

const styles = themed(() => StyleSheet.create({
  root: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    zIndex: 100,
    backgroundColor: studio.backgroundBody,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
  },
  dots: { flexDirection: 'row', gap: 7, alignItems: 'flex-end', height: 34 },
  ball: { width: 9, height: 9, borderRadius: 5, backgroundColor: brandRed },
}));
