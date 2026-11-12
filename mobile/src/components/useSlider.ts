// Drag core for faders, knobs and the seek bar, running on the UI thread (gesture-handler +
// reanimated): the control follows the finger every display frame (60/120 Hz) with no React
// re-render, and the app state (store, audio volumes, the record's label) is updated a few times a
// second plus once on release (user asked, 2026-11-09: «всё двигается с задержками, как 10 fps»).
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Gesture } from 'react-native-gesture-handler';
import { Easing, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

type Opts = {
  value: number;
  onChange: (v: number) => void;
  axis: 'x' | 'y';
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
const clamp01 = (x: number) => {
  'worklet';
  return Math.max(0, Math.min(1, x));
};

export function useSlider(opts: Opts) {
  const v = useSharedValue(opts.value);
  const active = useSharedValue(0);
  const size = useSharedValue(opts.length ?? 1);
  const start = useSharedValue(0);
  const lastCommit = useSharedValue(0);
  const lastLive = useSharedValue(0);

  // Callbacks change every render; the gesture reads them through a ref so it never rebuilds mid-drag.
  const cb = useRef(opts);
  useLayoutEffect(() => {
    cb.current = opts;
  });

  useEffect(() => {
    if (opts.length) size.value = opts.length;
  }, [opts.length, size]);

  // Follow the value from outside (store, playback) unless the finger is on the control.
  useEffect(() => {
    if (active.value) return;
    const d = Math.abs(v.value - opts.value);
    v.value =
      opts.follow && d < 0.08
        ? withTiming(opts.value, { duration: opts.follow, easing: Easing.linear })
        : withTiming(opts.value, { duration: 90, easing: Easing.out(Easing.quad) });
  }, [opts.value, opts.follow, v, active]);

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
      .onStart(() => {
        start.value = v.value;
        active.value = 1;
        lastCommit.value = 0;
        lastLive.value = 0;
        scheduleOnRN(setActive, true);
      })
      .onUpdate((e) => {
        const d = axis === 'x' ? e.translationX : e.translationY;
        const next = clamp01(start.value + (invert ? -d : d) / size.value);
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
        scheduleOnRN(commit, v.value, true);
        scheduleOnRN(setActive, false);
      });
    const directional =
      axis === 'x' ? pan.activeOffsetX([-3, 3]).failOffsetY([-14, 14]) : pan.activeOffsetY([-3, 3]).failOffsetX([-24, 24]);

    if (!tapToJump) return directional;
    const tap = Gesture.Tap()
      .maxDistance(6)
      .onEnd((e, success) => {
        if (!success) return;
        const p = axis === 'x' ? e.x : e.y;
        const target = clamp01(invert ? 1 - p / size.value : p / size.value);
        v.value = withTiming(target, { duration: 120, easing: Easing.out(Easing.quad) });
        scheduleOnRN(commit, target, true);
      });
    return Gesture.Race(directional, tap);
  }, [axis, invert, tapToJump, v, active, size, start, lastCommit, lastLive]);
  /* eslint-enable react-hooks/refs, react-hooks/immutability, react-hooks/purity */

  return { v, active, size, gesture };
}
