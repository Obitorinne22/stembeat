// Drag core for faders, knobs and the seek bar, running on the UI thread (gesture-handler +
// reanimated): the control follows the finger every display frame (60/120 Hz) with no React
// re-render, and the app state (store, audio volumes, the record's label) is updated a few times a
// second plus once on release (user asked, 2026-11-09: «всё двигается с задержками, как 10 fps»).
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Gesture } from 'react-native-gesture-handler';
import { cancelAnimation, Easing, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

type Opts = {
  value: number;
  onChange: (v: number) => void;
  /** 'xy' (knobs): up or right raises the value, down or left lowers it, so a sideways drag works too. */
  axis: 'x' | 'y' | 'xy';
  /** Pixels for the full 0..1 range (track length, or a fixed throw for knobs). */
  length?: number;
  /** A tap jumps to the touched point (uses the measured length). */
  tapToJump?: boolean;
  /** Only commit when the finger lifts (seek bar). */
  commitOnRelease?: boolean;
  /** Upward drag increases (vertical faders, knobs). */
  invert?: boolean;
  /** Ease outside value changes over this many ms (playback position arrives 4×/s). */
  follow?: number;
  /** JS thread: dragging started/stopped. */
  onActive?: (active: boolean) => void;
  /** JS thread, throttled: the live value while dragging (for labels). */
  onLive?: (v: number) => void;
};

// While dragging: the live value goes out often (sound, labels), the store less often, because a
// store write re-renders every screen that lists tracks.
const LIVE_MS = 50;
const COMMIT_MS = 220;
// A NaN here would stick the control for good: NaN + anything is NaN, so every later drag would
// stay NaN (2026-12-25 slider check). Anything not a finite number counts as 0.
const clamp01 = (x: number) => {
  'worklet';
  return Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0;
};
const safe = (x: number | undefined | null) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);

export function useSlider(opts: Opts) {
  const value = safe(opts.value);
  const v = useSharedValue(value);
  const active = useSharedValue(0);
  const size = useSharedValue(opts.length && opts.length > 1 ? opts.length : 1);
  const start = useSharedValue(0);
  const lastCommit = useSharedValue(0);
  const lastLive = useSharedValue(0);

  // Callbacks change every render; the gesture reads them through a ref so it never rebuilds mid-drag.
  const cb = useRef(opts);
  useLayoutEffect(() => {
    cb.current = opts;
  });

  useEffect(() => {
    if (opts.length && Number.isFinite(opts.length) && opts.length > 1) size.value = opts.length;
  }, [opts.length, size]);

  // Follow the value from outside (store, playback) unless the finger is on the control.
  useEffect(() => {
    if (active.value) return;
    const d = Math.abs(v.value - value);
    v.value =
      opts.follow && d < 0.08
        ? withTiming(value, { duration: opts.follow, easing: Easing.linear })
        : withTiming(value, { duration: 90, easing: Easing.out(Easing.quad) });
  }, [value, opts.follow, v, active]);

  const { axis } = opts;
  const invert = !!opts.invert;
  const tapToJump = !!opts.tapToJump;

  // The gesture callbacks are worklets that run on the UI thread when the finger moves, not during
  // render; the React Compiler lint cannot tell, so its render-purity rules are off for this block.
  /* eslint-disable react-hooks/refs, react-hooks/immutability, react-hooks/purity */
  const gesture = useMemo(() => {
    // Plain JS functions, called from the UI thread with scheduleOnRN.
    const commit = (x: number, final: boolean) => {
      if (final || !cb.current.commitOnRelease) cb.current.onChange(Math.round(x * 1000) / 1000);
    };
    const live = (x: number) => cb.current.onLive?.(x);
    const setActive = (a: boolean) => cb.current.onActive?.(a);

    const pan = Gesture.Pan()
      .shouldCancelWhenOutside(false)
      // A new touch always starts clean: if an earlier drag was cut off without its end (a call,
      // a system swipe, the screen closing under the finger), the control must not stay «held»
      // and ignore the value from outside.
      .onBegin(() => {
        active.value = 0;
      })
      .onStart(() => {
        // Stop the easing towards the last value, so the drag starts exactly where the thumb is.
        cancelAnimation(v);
        start.value = clamp01(v.value);
        active.value = 1;
        lastCommit.value = 0;
        lastLive.value = 0;
        scheduleOnRN(setActive, true);
      })
      .onUpdate((e) => {
        const d = axis === 'x' ? e.translationX : axis === 'y' ? e.translationY : e.translationY - e.translationX;
        const next = clamp01(start.value + (invert ? -d : d) / Math.max(1, size.value));
        v.value = next;
        const now = Date.now();
        if (now - lastLive.value > LIVE_MS) {
          lastLive.value = now;
          scheduleOnRN(live, next);
        }
        if (now - lastCommit.value > COMMIT_MS) {
          lastCommit.value = now;
          scheduleOnRN(commit, next, false);
        }
      })
      .onFinalize((_, success) => {
        if (!success && !active.value) return;
        active.value = 0;
        scheduleOnRN(commit, clamp01(v.value), true);
        scheduleOnRN(setActive, false);
      });
    const directional =
      axis === 'x'
        ? pan.activeOffsetX([-3, 3]).failOffsetY([-14, 14])
        : axis === 'y'
          ? pan.activeOffsetY([-3, 3]).failOffsetX([-24, 24])
          : pan.activeOffsetX([-3, 3]).activeOffsetY([-3, 3]);

    if (!tapToJump) return directional;
    const tap = Gesture.Tap()
      .maxDistance(6)
      .onEnd((e, success) => {
        if (!success) return;
        const p = axis === 'x' ? e.x : e.y;
        const target = clamp01(invert ? 1 - p / Math.max(1, size.value) : p / Math.max(1, size.value));
        v.value = withTiming(target, { duration: 120, easing: Easing.out(Easing.quad) });
        scheduleOnRN(commit, target, true);
      });
    return Gesture.Race(directional, tap);
  }, [axis, invert, tapToJump, v, active, size, start, lastCommit, lastLive]);
  /* eslint-enable react-hooks/refs, react-hooks/immutability, react-hooks/purity */

  return { v, active, size, gesture };
}
