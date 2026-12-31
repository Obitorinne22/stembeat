// Launch animation of the bess music logo (user, 2026-12-31). It starts from exactly what the native
// splash shows (the static «bm» on the theme's background, same size and place), so there is no flash,
// then in about 1.3 s: a coral light runs along the b (stroke draw-on), the two coral arches of the m
// pop with a spring, the mark rises and the «bess music» wordmark slides in under it; then it all fades
// into the app. Reduce Motion: the static mark and wordmark, then a quick fade.
import { useEffect, useState } from 'react';
import { Platform, StyleSheet } from 'react-native';
import Animated, {
  Easing,
  FadeOut,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { G, Path } from 'react-native-svg';

import { tr } from '@/lib/i18n';
import { BM_B_BOWL, BM_B_STEM, BM_BOX, BM_CORAL, BM_LEN, BM_M_ARCH_1, BM_M_ARCH_2 } from '@/lib/bmLogo';
import { studio, themed } from '@/theme';
import { BM_VIEWBOX, bmHeight, bmInk, strokeProps, wordHeight, BmWordmark as Wordmark } from './BmLogo';

/** The mark's width on the native splash: the splash PNG is 1024 wide with the mark at half of it,
 * shown 340 pt wide on iOS and 288 dp on Android (app.json, expo-splash-screen). */
export const SPLASH_MARK = Platform.OS === 'android' ? 144 : 170;
const WORD_SIZE = 30;
const GAP = 22;
const SHOW_MS = 1500;
/** Once per start: a new language or theme draws the root again, which is not a launch. */
let launched = false;

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** Where an arch springs from: the middle of its two legs at the baseline, as a share of the box. */
const origin = (cx: number) => `${((cx - BM_BOX.x) / BM_BOX.w) * 100}% ${((93 - BM_BOX.y) / BM_BOX.h) * 100}%`;

function Arch({ d, cx, delay, run }: { d: string; cx: number; delay: number; run: boolean }) {
  const s = useSharedValue(1);
  useEffect(() => {
    if (!run) return;
    s.value = withDelay(
      delay,
      withSequence(
        withTiming(0.55, { duration: 120, easing: Easing.in(Easing.quad) }),
        withSpring(1, { damping: 7, stiffness: 260, mass: 0.6 }),
      ),
    );
  }, [run, delay, s]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: origin(cx) }, style]}>
      <Svg width="100%" height="100%" viewBox={BM_VIEWBOX}>
        <Path d={d} stroke={BM_CORAL} {...strokeProps} />
      </Svg>
    </Animated.View>
  );
}

export function SplashOverlay() {
  const reduce = useReducedMotion();
  const run = !reduce;
  const [show, setShow] = useState(!launched);

  // Coral light along the b: 1 = not drawn, 0 = drawn; then it fades back to the b's own colour.
  const stem = useSharedValue(1);
  const bowl = useSharedValue(1);
  const light = useSharedValue(1);
  // Mark rises, wordmark slides in.
  const rise = useSharedValue(run ? 0 : 1);

  useEffect(() => {
    launched = true;
    if (run) {
      const ease = Easing.out(Easing.cubic);
      stem.value = withTiming(0, { duration: 260, easing: Easing.in(Easing.quad) });
      bowl.value = withDelay(220, withTiming(0, { duration: 380, easing: ease }));
      light.value = withDelay(650, withTiming(0, { duration: 350 }));
      rise.value = withDelay(620, withTiming(1, { duration: 520, easing: ease }));
    }
    const t = setTimeout(() => setShow(false), run ? SHOW_MS : 500);
    return () => clearTimeout(t);
  }, [run, stem, bowl, light, rise]);

  const stemProps = useAnimatedProps(() => ({ strokeDashoffset: stem.value * BM_LEN.stem, strokeOpacity: light.value }));
  const bowlProps = useAnimatedProps(() => ({ strokeDashoffset: bowl.value * BM_LEN.bowl, strokeOpacity: light.value }));
  const shift = (GAP + wordHeight(WORD_SIZE)) / 2;
  const markStyle = useAnimatedStyle(() => ({ transform: [{ translateY: -shift * rise.value }] }));
  const wordStyle = useAnimatedStyle(() => ({ opacity: rise.value, transform: [{ translateY: 14 * (1 - rise.value) }] }));

  if (!show) return null;
  const w = SPLASH_MARK;
  const h = bmHeight(w);
  return (
    <Animated.View exiting={FadeOut.duration(280)} style={styles.root} accessibilityLabel={tr('bess music загружается')}>
      <Animated.View style={[{ width: w, height: h }, markStyle]}>
        <Svg width={w} height={h} viewBox={BM_VIEWBOX} style={StyleSheet.absoluteFill}>
          <G stroke={bmInk()} {...strokeProps}>
            <Path d={BM_B_STEM} />
            <Path d={BM_B_BOWL} />
          </G>
          {run ? (
            <G stroke={BM_CORAL} {...strokeProps}>
              <AnimatedPath d={BM_B_STEM} strokeDasharray={[BM_LEN.stem, BM_LEN.stem]} animatedProps={stemProps} />
              <AnimatedPath d={BM_B_BOWL} strokeDasharray={[BM_LEN.bowl, BM_LEN.bowl]} animatedProps={bowlProps} />
            </G>
          ) : null}
        </Svg>
        <Arch d={BM_M_ARCH_1} cx={69} delay={420} run={run} />
        <Arch d={BM_M_ARCH_2} cx={101} delay={520} run={run} />
        <Animated.View style={[styles.word, { top: h + GAP }, wordStyle]}>
          <Wordmark size={WORD_SIZE} />
        </Animated.View>
      </Animated.View>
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
  },
  word: { position: 'absolute', left: -400, right: -400, alignItems: 'center' },
}));
