// Shared beat clock for the record's glow: the playing player reports its media position here
// (a few times a second) and the glow extrapolates it every frame on the UI thread, so pulses land
// on the track's beat grid instead of a free-running timer (user asked, 2026-11-09).
import { useEffect } from 'react';
import { makeMutable, useFrameCallback, useSharedValue } from 'react-native-reanimated';

export const beatAnchor = makeMutable({ pos: 0, rate: 1, seq: 0 });

export function anchorBeat(pos: number, rate = 1) {
  beatAnchor.value = { pos, rate, seq: beatAnchor.value.seq + 1 };
}

/**
 * A kick-like envelope (1 on each beat, decaying before the next) on the UI thread, following the
 * player's position. `bpm` is the track's own tempo (the media position already runs at the Темп rate).
 * Without a BPM it beats at 92. Stays 0 while not active.
 */
export function useBeatPulse(bpm: number | null | undefined, offset: number | null | undefined, active: boolean) {
  const pulse = useSharedValue(0);
  const local = useSharedValue({ seq: -1, start: 0, pos: 0, rate: 1 });
  const bps = (bpm && bpm > 40 ? bpm : 92) / 60;
  const off = offset ?? 0;
  const clock = useFrameCallback((f) => {
    const a = beatAnchor.value;
    const l = local.value;
    const t = f.timestamp;
    if (a.seq !== l.seq) {
      const predicted = l.pos + ((t - l.start) / 1000) * l.rate;
      const keep = l.seq >= 0 && Math.abs(predicted - a.pos) < 0.08;
      local.value = { seq: a.seq, start: t, pos: keep ? predicted : a.pos, rate: a.rate };
    }
    const L = local.value;
    const pos = L.pos + ((t - L.start) / 1000) * L.rate;
    const ph = ((((pos - off) * bps) % 1) + 1) % 1;
    pulse.value = Math.exp(-ph * 5);
  }, false);
  useEffect(() => {
    clock.setActive(active);
    if (!active) pulse.set(0);
    return () => clock.setActive(false);
  }, [clock, active, pulse]);
  return pulse;
}
