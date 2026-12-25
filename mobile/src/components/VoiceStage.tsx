// The middle of the recording screen: a wide wave that slides under a fixed playhead, as in voice
// recorders. The beat is the dim wave behind, the takes are bright on top of it, and what is being
// recorded right now grows in red (red = recording, the only place it appears). Drag to move along
// the track. The strip moves with a transform only; its content re-draws once per 5-second chunk.
import * as Haptics from 'expo-haptics';
import { memo, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import Svg, { Path } from 'react-native-svg';

import { apiFetch } from '@/lib/api';
import type { Peaks } from '@/lib/dj';
import { formatTime, seek, usePlayer } from '@/lib/player';
import type { Track } from '@/lib/store';
import { moveShift, takeIn, takeOut, takeStart, type StudioTake } from '@/lib/studio';
import { font, studio, themed } from '@/theme';
import { tr } from '@/lib/i18n';

const PPS = 40;
/** One bar = 0.1 s, the step the recorder samples loudness with. */
const BAR = 4;
const CHUNK_SEC = 5;
const CHUNK = CHUNK_SEC * PPS;
const RULER = 22;

/** One rounded bar, mirrored around the middle. */
const bar = (x: number, mid: number, h: number) => `M${(x + 1.25).toFixed(1)},${(mid - h).toFixed(1)}v${(h * 2).toFixed(1)}`;

/** Loudness of the beat at a moment, 0..1: real peaks when the server has them, else its beat grid. */
function beatAmp(t: number, peaks: Peaks | null, bpm: number, off: number) {
  if (peaks) {
    let a = 0;
    const from = Math.floor(t / peaks.hop);
    const to = Math.max(from + 1, Math.floor((t + 0.1) / peaks.hop));
    for (const s of ['drums', 'bass', 'other'] as const) {
      const arr = peaks.stems[s];
      if (!arr) continue;
      let m = 0;
      for (let i = from; i < to; i++) m = Math.max(m, arr[i] ?? 0);
      a = Math.max(a, m / 100);
    }
    return a;
  }
  const b = 60 / (bpm || 92);
  const ph = ((((t - off) / b) % 1) + 1) % 1;
  return 0.22 + 0.5 * Math.exp(-ph * 4);
}

const Chunk = memo(function Chunk({ i, height, length, peaks, bpm, off, takes }: {
  i: number;
  height: number;
  length: number;
  peaks: Peaks | null;
  bpm: number;
  off: number;
  takes: StudioTake[];
}) {
  const { beat, voice } = useMemo(() => {
    const mid = height / 2;
    let beat = '';
    let voice = '';
    for (let x = 0; x < CHUNK; x += BAR) {
      const t = i * CHUNK_SEC + x / PPS;
      if (t > length) break;
      beat += bar(x, mid, Math.max(1, beatAmp(t, peaks, bpm, off) * mid * 0.62));
      let lv = 0;
      for (const k of takes) {
        if (!k.on || t < takeIn(k) || t >= takeOut(k)) continue;
        lv = Math.max(lv, 0.05 + (k.levels[Math.floor(((t - takeStart(k)) / Math.max(0.01, k.duration)) * k.levels.length)] ?? 0));
      }
      if (lv) voice += bar(x, mid, Math.max(1.5, Math.min(1, lv) * mid * 0.92));
    }
    return { beat, voice };
  }, [i, height, length, peaks, bpm, off, takes]);
  return (
    <View style={{ position: 'absolute', left: i * CHUNK, top: 0 }}>
      <Svg width={CHUNK} height={height}>
        {beat ? <Path d={beat} stroke={studio.textPrimary} strokeOpacity={0.2} strokeWidth={2.4} strokeLinecap="round" /> : null}
        {voice ? <Path d={voice} stroke={studio.textStrong} strokeWidth={2.4} strokeLinecap="round" /> : null}
      </Svg>
      {i * CHUNK_SEC <= length ? (
        <View style={styles.tick}>
          <View style={styles.tickLine} />
          <Text style={styles.tickText}>{formatTime(i * CHUNK_SEC)}</Text>
        </View>
      ) : null}
    </View>
  );
});

/** «0:12.4»: moving by a beat is less than a second. */
export const clockTenths = (s: number) => `${formatTime(s)}.${Math.floor((Math.max(0, s) % 1) * 10)}`;

export function VoiceStage({ track, takes: saved, length, recording, live, selected, onMove, style }: {
  track: Track;
  selected: string | null;
  /** A take was held and dragged to another place, by this many seconds. */
  onMove: (id: string, shift: number) => void;
  takes: StudioTake[];
  length: number;
  recording: { at: number } | null;
  /** The last loudness samples of the running recording and how long it has run, seconds. */
  live: { levels: number[]; seconds: number };
  style?: object;
}) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [peaks, setPeaks] = useState<Peaks | null>(null);
  useEffect(() => {
    if (!track.jobId || track.demo) return;
    let on = true;
    apiFetch(`/jobs/${track.jobId}/peaks?hop=0.05`)
      .then(async (r) => (r.ok ? ((await r.json()) as Peaks) : null))
      .then((p) => {
        if (on && p?.stems && p.hop > 0) setPeaks(p);
      })
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [track.jobId, track.demo]);

  // Hold a take, then drag: it moves along the beat while the wave stands still.
  const [moving, setMoving] = useState<{ id: string; d: number } | null>(null);
  const takes = useMemo(
    () => (moving ? saved.map((k) => (k.id === moving.id ? { ...k, recordedAt: k.recordedAt + moving.d } : k)) : saved),
    [saved, moving],
  );
  const movingTake = moving ? takes.find((k) => k.id === moving.id) : null;
  const grab = (t: number) => {
    const under = saved.filter((k) => k.on && t >= takeIn(k) && t < takeOut(k));
    const k = under.find((u) => u.id === selected) ?? under[under.length - 1];
    if (!k) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setMoving({ id: k.id, d: 0 });
  };
  const shiftTo = (raw: number) =>
    setMoving((m) => {
      const k = m && saved.find((s) => s.id === m.id);
      return m && k ? { ...m, d: moveShift(k, raw, length, track.bpm) } : m;
    });
  const drop = (raw: number, ok: boolean) => {
    const k = moving && saved.find((s) => s.id === moving.id);
    setMoving(null);
    if (!k || !ok) return;
    const d = moveShift(k, raw, length, track.bpm);
    if (d) onMove(k.id, d);
  };

  const position = usePlayer((p) => p.position);
  const x = useSharedValue(position);
  const from = useSharedValue(0);
  const held = useSharedValue(false);
  useEffect(() => {
    if (held.get()) return;
    const step = position - x.get();
    // Forward motion glides over one position tick; a jump (seek) snaps.
    x.set(step > 0 && step < 0.6 ? withTiming(position, { duration: 260, easing: Easing.linear }) : position);
  }, [position, x, held]);
  const strip = useAnimatedStyle(() => ({ transform: [{ translateX: box.w / 2 - x.value * PPS }] }));

  const drag = Gesture.Pan()
    .enabled(!recording && length > 0)
    .activeOffsetX([-6, 6])
    .failOffsetY([-12, 12])
    .onStart(() => {
      held.set(true);
      from.set(x.get());
    })
    .onUpdate((e) => {
      x.set(Math.max(0, Math.min(length, from.get() - e.translationX / PPS)));
    })
    .onFinalize((_, ok) => {
      if (ok) scheduleOnRN(seek, x.get());
      held.set(false);
    });

  const move = Gesture.Pan()
    .enabled(!recording && saved.length > 0)
    .activateAfterLongPress(260)
    .onStart((e) => {
      scheduleOnRN(grab, x.get() + (e.x - box.w / 2) / PPS);
    })
    .onUpdate((e) => {
      scheduleOnRN(shiftTo, e.translationX / PPS);
    })
    .onEnd((e, ok) => {
      scheduleOnRN(drop, e.translationX / PPS, ok);
    });

  const waveH = Math.max(0, box.h - RULER);
  const at = Math.floor(position / CHUNK_SEC);
  const span = Math.ceil(box.w / CHUNK) + 1;
  const chunks: number[] = [];
  for (let i = Math.max(0, at - span); i <= at + span; i++) chunks.push(i);

  const liveW = live.levels.length * BAR;
  const livePath = recording && waveH ? live.levels.map((lv, i) => bar(i * BAR, waveH / 2, Math.max(1.5, Math.min(1, lv + 0.05) * waveH * 0.46))).join('') : '';

  return (
    <GestureDetector gesture={Gesture.Race(drag, move)}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={tr('Дорожка: бит и голос. Проведи в сторону, чтобы перейти к другому месту')}
        accessibilityValue={{ text: formatTime(position) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) =>
          !recording && seek(Math.max(0, Math.min(length, position + (e.nativeEvent.actionName === 'increment' ? 5 : -5))))
        }
        onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        style={[styles.box, style]}
      >
        <View pointerEvents="none" style={[styles.axis, { top: waveH / 2 }]} />
        {waveH > 0 ? (
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, strip]}>
            {chunks.map((i) => (
              <Chunk key={i} i={i} height={waveH} length={length} peaks={peaks} bpm={track.bpm ?? 0} off={track.beatOffset ?? 0} takes={takes} />
            ))}
            {livePath ? (
              <Svg width={liveW} height={waveH} style={{ position: 'absolute', top: 0, left: (recording!.at + live.seconds) * PPS - liveW }}>
                <Path d={livePath} stroke={studio.red} strokeWidth={2.4} strokeLinecap="round" />
              </Svg>
            ) : null}
          </Animated.View>
        ) : null}
        {movingTake ? (
          <View pointerEvents="none" style={styles.badge}>
            <Text style={styles.badgeText}>{tr('{name} с {1}', { name: movingTake.name, 1: clockTenths(takeIn(movingTake)) })}</Text>
          </View>
        ) : null}
        <View pointerEvents="none" style={[styles.head, { bottom: RULER }, recording && { backgroundColor: studio.red }]}>
          <View style={[styles.headDot, recording && { backgroundColor: studio.red }]} />
        </View>
      </View>
    </GestureDetector>
  );
}

const styles = themed(() => StyleSheet.create({
  box: { overflow: 'hidden' },
  badge: { position: 'absolute', top: 14, alignSelf: 'center', paddingHorizontal: 14, height: 34, borderRadius: 17, justifyContent: 'center', backgroundColor: studio.primary },
  badgeText: { ...font.semibold, fontSize: 14, color: studio.onPrimary, fontVariant: ['tabular-nums'] },
  axis: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: studio.outline },
  tick: { height: RULER, paddingTop: 6 },
  tickLine: { position: 'absolute', left: 0, top: 0, width: 1, height: 5, backgroundColor: studio.textMuted },
  tickText: { ...font.medium, fontSize: 11, color: studio.textMuted, fontVariant: ['tabular-nums'] },
  head: { position: 'absolute', top: 0, left: '50%', width: 2, marginLeft: -1, backgroundColor: studio.textStrong },
  headDot: { position: 'absolute', top: 0, left: -4, width: 10, height: 10, borderRadius: 5, backgroundColor: studio.textStrong },
}));
