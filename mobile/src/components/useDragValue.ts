// Shared drag logic for faders, knobs and the seek bar: the control follows the finger every frame
// from local state, while the (heavier) store update is throttled and always lands on release.
import { useLayoutEffect, useRef, useState } from 'react';
import { PanResponder, type GestureResponderEvent, type PanResponderGestureState } from 'react-native';

const COMMIT_MS = 40;

type Opts = {
  value: number;
  /** Called while dragging (throttled) and once on release. */
  onChange: (v: number) => void;
  /** Value after a drag of (dx, dy) that started at `start`. */
  fromDrag: (start: number, g: PanResponderGestureState) => number;
  /** Optional: value for a plain tap at locationX/Y (no drag). */
  fromTap?: (e: GestureResponderEvent) => number | null;
  /** Commit only on release (seek bar: seeking 4 players on every frame is too heavy). */
  commitOnRelease?: boolean;
};

const clamp = (v: number) => Math.max(0, Math.min(1, v));

export function useDragValue(opts: Opts) {
  const [drag, setDrag] = useState<number | null>(null);
  const latest = useRef(opts);
  useLayoutEffect(() => {
    latest.current = opts;
  });

  // Refs are read only inside the gesture callbacks, never during render.
  // eslint-disable-next-line react-hooks/refs
  const [pan] = useState(() => {
    let start = 0;
    let current = 0;
    let lastCommit = 0;
    let tapValue: number | null = null;
    const commit = (v: number, force = false) => {
      const now = Date.now();
      if (force || (!latest.current.commitOnRelease && now - lastCommit > COMMIT_MS)) {
        lastCommit = now;
        latest.current.onChange(Math.round(v * 1000) / 1000);
      }
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        start = latest.current.value;
        current = start;
        tapValue = latest.current.fromTap?.(e) ?? null;
        setDrag(start);
      },
      onPanResponderMove: (_, g) => {
        current = clamp(latest.current.fromDrag(start, g));
        setDrag(current);
        commit(current);
      },
      onPanResponderRelease: (_, g) => {
        const isTap = Math.abs(g.dx) < 4 && Math.abs(g.dy) < 4;
        const final = isTap && tapValue !== null ? clamp(tapValue) : current;
        commit(final, true);
        setDrag(null);
      },
      onPanResponderTerminate: () => {
        commit(current, true);
        setDrag(null);
      },
    });
  });

  return { shown: drag ?? opts.value, dragging: drag !== null, handlers: pan.panHandlers };
}
