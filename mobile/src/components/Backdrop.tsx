// The screen takes the cover's colour, like the home screen: the cover blurred under a dark veil, or
// the track's own dark colour when it has no cover. Glass shows only over something: on plain black
// the panels of the recording screen were invisible (user asked twice, 2026-12-25), so the colour
// goes on to the bottom of the screen.
//
// Soft lights drift in it, hardly noticeable, a little livelier while music plays (user, 2026-12-25:
// «немножечко переливается»). One clock for all screens, so the player opens over the same picture.
// Battery: about 30 steps a second, only on the screen in front, and with nothing playing it comes to
// rest after a minute. «Уменьшение движения» of the phone: it stands still. Transforms and opacity only.
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused } from 'expo-router';
import { useEffect, useId, useState } from 'react';
import { AppState, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { makeMutable, useAnimatedStyle, useFrameCallback, useReducedMotion, useSharedValue } from 'react-native-reanimated';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { artColor } from '@/lib/artColor';
import { usePlayer } from '@/lib/player';
import { useScenePlayer } from '@/lib/scenePlayer';
import { themed, isLight, night, veil } from '@/theme';

/** Seconds of drift so far, and how lively it is now: 0 = at rest, 1 = music plays. */
const clock = makeMutable(0);
const life = makeMutable(0);
const IDLE = 0.4;
const REST_AFTER = 60_000;
const STEP = 32;

/** Moves the shared clock while the screen it is on is in front. */
function Drift() {
  const music = usePlayer((s) => s.playing);
  const scene = useScenePlayer((s) => s.playing);
  const playing = music || scene;
  const [awake, setAwake] = useState(AppState.currentState !== 'background');
  const goal = useSharedValue(IDLE);
  const waited = useSharedValue(0);

  const frames = useFrameCallback((f) => {
    waited.set(waited.get() + Math.min(100, f.timeSincePreviousFrame ?? 16));
    if (waited.get() < STEP) return;
    const dt = waited.get() / 1000;
    waited.set(0);
    // Speeds up and slows down over a second or two, never with a jerk.
    life.set(life.get() + (goal.get() - life.get()) * Math.min(1, dt * 1.2));
    clock.set(clock.get() + dt * life.get());
  }, false);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setAwake(s === 'active'));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!awake) return;
    goal.set(playing ? 1 : IDLE);
    frames.setActive(true);
    let stop: ReturnType<typeof setTimeout> | undefined;
    const rest = playing
      ? undefined
      : setTimeout(() => {
          goal.set(0);
          stop = setTimeout(() => frames.setActive(false), 5000);
        }, REST_AFTER);
    return () => {
      clearTimeout(rest);
      clearTimeout(stop);
      frames.setActive(false);
    };
  }, [awake, playing, goal, frames]);
  return null;
}

export function Backdrop({ uri, seed, still }: {
  uri: string | null | undefined;
  seed: string;
  /** Behind a sheet: moves along with the screen under it, does not drive the clock itself. */
  still?: boolean;
}) {
  const { width: w, height: h } = useWindowDimensions();
  const focused = useIsFocused();
  const calm = useReducedMotion();
  const day = isLight();
  const color = artColor(seed);
  // In the light theme the lights are paper over a cover, and the track's pastel without one.
  const light = uri ? night.textStrong : day ? color.dayLight : color.light;
  const power = uri ? 0.13 : 0.42;

  // Unequal periods (about 20 to 35 s with music), so the picture never visibly repeats.
  const cover = useAnimatedStyle(() => {
    const t = clock.value;
    return {
      transform: [
        { translateX: Math.sin(t * 0.21) * w * 0.05 },
        { translateY: Math.cos(t * 0.17) * h * 0.03 },
        { rotate: `${Math.sin(t * 0.13) * 4}deg` },
        { scale: 1.42 },
      ],
    };
  });
  const over = useAnimatedStyle(() => {
    const t = clock.value;
    return {
      opacity: 0.32 + Math.sin(t * 0.19) * 0.14,
      transform: [
        { translateX: -Math.sin(t * 0.18) * w * 0.07 },
        { translateY: Math.sin(t * 0.23) * h * 0.04 },
        { rotate: `${180 + Math.cos(t * 0.15) * 5}deg` },
        { scale: 1.5 },
      ],
    };
  });
  const left = useAnimatedStyle(() => {
    const t = clock.value;
    return {
      opacity: power * (1 + life.value * 0.25 + Math.sin(t * 0.29) * 0.2),
      transform: [{ translateX: Math.sin(t * 0.25) * w * 0.22 }, { translateY: Math.cos(t * 0.19) * h * 0.08 }],
    };
  });
  const right = useAnimatedStyle(() => {
    const t = clock.value;
    return {
      opacity: power * (1 + life.value * 0.25 + Math.cos(t * 0.24) * 0.2),
      transform: [{ translateX: -Math.sin(t * 0.2 + 0.4) * w * 0.24 }, { translateY: -Math.sin(t * 0.27) * h * 0.07 }],
    };
  });
  const top = useAnimatedStyle(() => {
    const t = clock.value;
    return {
      opacity: power * (0.45 + life.value * 0.2 + Math.sin(t * 0.22 + 1) * 0.15),
      transform: [{ translateX: Math.cos(t * 0.23) * w * 0.2 }, { translateY: Math.sin(t * 0.18) * h * 0.06 }],
    };
  });

  return (
    <View style={styles.box} pointerEvents="none">
      {focused && !still && !calm ? <Drift /> : null}
      {uri ? (
        <>
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: 0.8 }, cover]}>
            <Image source={{ uri }} blurRadius={60} contentFit="cover" transition={450} style={StyleSheet.absoluteFill} />
          </Animated.View>
          {/* The same cover upside down over it: its colours run through each other. */}
          <Animated.View style={[StyleSheet.absoluteFill, over]}>
            <Image source={{ uri }} blurRadius={60} contentFit="cover" transition={450} style={StyleSheet.absoluteFill} />
          </Animated.View>
        </>
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: day ? color.day : color.glow, opacity: 0.8 }]} />
      )}
      <LinearGradient
        // Deeper over a cover: small text must read on a white one too.
        colors={
          uri
            ? day ? [veil(0.74), veil(0.8), veil(0.88)] : [veil(0.42), veil(0.64), veil(0.8)]
            : day ? [veil(0.1), veil(0.3), veil(0.5)] : [veil(0.35), veil(0.55), veil(0.72)]
        }
        locations={[0, 0.45, 1]}
        style={StyleSheet.absoluteFill}
      />
      <Light color={light} w={w * 1.5} h={h * 0.6} x={w * 0.08} y={h * 0.62} style={left} />
      <Light color={light} w={w * 1.6} h={h * 0.56} x={w * 0.95} y={h * 0.92} style={right} />
      <Light color={light} w={w * 1.4} h={h * 0.5} x={w * 0.85} y={h * 0.14} style={top} />
    </View>
  );
}

/** A soft round light centred on x, y. Drawn once; only its layer moves. */
function Light({ color, w, h, x, y, style }: {
  color: string;
  w: number;
  h: number;
  x: number;
  y: number;
  style: React.ComponentProps<typeof Animated.View>['style'];
}) {
  const id = `l${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <Animated.View style={[{ position: 'absolute', width: w, height: h, left: x - w / 2, top: y - h / 2 }, style]}>
      <Svg width={w} height={h}>
        <Defs>
          <RadialGradient id={id} cx="0.5" cy="0.5" rx="0.5" ry="0.5">
            <Stop offset="0" stopColor={color} stopOpacity="1" />
            <Stop offset="0.35" stopColor={color} stopOpacity="0.62" />
            <Stop offset="0.7" stopColor={color} stopOpacity="0.16" />
            <Stop offset="1" stopColor={color} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect width={w} height={h} fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
}

const styles = themed(() => StyleSheet.create({
  box: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden' },
}));
