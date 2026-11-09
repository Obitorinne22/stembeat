// Shared beat clock for the record's glow: the playing player reports its media position here
// (a few times a second) and the glow extrapolates it every frame on the UI thread, so pulses land
// on the track's beat grid instead of a free-running timer (user asked, 2026-11-09).
import { makeMutable } from 'react-native-reanimated';

export const beatAnchor = makeMutable({ pos: 0, rate: 1, seq: 0 });

export function anchorBeat(pos: number, rate = 1) {
  beatAnchor.value = { pos, rate, seq: beatAnchor.value.seq + 1 };
}
