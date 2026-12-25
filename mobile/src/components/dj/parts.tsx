// Pieces of the DJ console (app/dj.tsx): jog wheel, scrolling stem waveform, beat ticks, track
// overview, channel fader and crossfader. Positions move on the UI thread from djClock, so the
// records and waves stay smooth while the JS side updates a few times a second.
import { Image } from 'expo-image';
import { memo, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useFrameCallback, useSharedValue } from 'react-native-reanimated';
import Svg, { Circle, Defs, Path, Rect } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import {
  bend,
  djDur,
  djGrabOn,
  djGrabPos,
  djNative,
  djClock,
  liveBpm,
  scrub,
  scrubBase,
  seekDeck,
  setOption,
  waveGrab,
  waveRelease,
  waveTo,
  useDj,
  useDjPos,
  type DeckId,
  type DeckState,
  type Peaks,
} from '@/lib/dj';
import { coverUri } from '@/lib/files';
import { useStore, type Track } from '@/lib/store';
import { STEM_ORDER, type StemId, font, themed, night as studio, nightStem as stem } from '@/theme';
import { HalftoneDefs } from '../Halftone';
import { useSlider } from '../useSlider';
import { tr } from '@/lib/i18n';

// Waveform pixels per second at each zoom; the top levels show single kicks and snares
// (user asked for a more detailed wave, 2026-11-25).
export const PPS = [40, 70, 120, 210, 360];
export const ZOOM_LABEL = ['½×', '1×', '2×', '3×', '5×'];
const CHUNK = 360;
const ORDER: StemId[] = ['bass', 'drums', 'other', 'vocals'];

/** Where the deck is right now on the UI thread (from the last published clock). */
function clockPos(c: { pos: number; speed: number; t: number }) {
  'worklet';
  return Math.max(0, c.pos + ((Date.now() - c.t) / 1000) * c.speed);
}

/**
 * The deck's position (seconds) every frame on the UI thread: under a finger exactly where the
 * finger put it, otherwise extrapolated from the clock.
 */
export function useDeckPos(id: DeckId) {
  const pos = useSharedValue(0);
  const clock = djClock[id];
  const on = djGrabOn[id];
  const at = djGrabPos[id];
  useFrameCallback(() => {
    pos.value = on.value ? at.value : clockPos(clock.value);
  });
  return pos;
}

/** A finger takes the deck (UI thread): returns the position it holds. */
function grab(id: DeckId) {
  'worklet';
  const p = djGrabOn[id].value ? djGrabPos[id].value : clockPos(djClock[id].value);
  djGrabPos[id].value = p;
  djGrabOn[id].value = true;
  return p;
}

/** Hold the deck at `t` track seconds (UI thread). */
function holdAt(id: DeckId, t: number) {
  'worklet';
  djGrabPos[id].value = t;
  djGrabOn[id].value = true;
}

/** The finger is off: the deck follows its clock again. */
function letGo(id: DeckId) {
  djGrabOn[id].value = false;
}

/** The finger moved the held deck by `dt` track seconds (UI thread). */
function moveGrab(id: DeckId, dt: number) {
  'worklet';
  const dur = djDur[id].value;
  let p = djGrabPos[id].value + dt;
  p = Math.max(0, dur > 0 ? Math.min(p, dur) : p);
  djGrabPos[id].value = p;
  return p;
}

export const fmtTime = (s: number, tenths = false) => {
  s = Math.max(0, s);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${String(m).padStart(2, '0')}:${tenths ? r.toFixed(1).padStart(4, '0') : String(Math.floor(r)).padStart(2, '0')}`;
};

// ---------------------------------------------------------------------------------------------

/**
 * The record: grooves, a stem-coloured label ring (or the track's cover), a white needle mark and a
 * glow from the cover or the stems. Turn it with a finger: paused it moves through the track,
 * playing it pushes the tempo for a moment. The readout in the middle does not turn.
 * With the native engine the record itself scratches (forwards and backwards, playing or paused);
 * the outer edge still nudges the tempo / moves through the track.
 */
export function Jog({
  id,
  size,
  deck,
  track,
  onBpm,
}: {
  id: DeckId;
  size: number;
  deck: DeckState;
  track: Track | null;
  onBpm: () => void;
}) {
  const pos = useDeckPos(id);
  const cover = track ? coverUri(track) : null;
  const c = size / 2;

  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${(pos.value * 200) % 360}deg` }] }));

  const onTurn = (deg: number) => {
    const d = useDj.getState().decks[id];
    if (!d.trackId) return;
    if (d.playing) bend(id, 1 + deg / 25);
    else scrub(id, scrubBase(id) + deg / 200);
  };
  const onRelease = () => {
    if (useDj.getState().decks[id].playing) bend(id, 1);
  };
  const last = useSharedValue(0);
  /** The finger came down on the record (scratch), not on its edge. */
  const scratching = useSharedValue(false);
  const held = useSharedValue(false);
  const pan = Gesture.Pan()
    .minDistance(1)
    .onBegin((e) => {
      last.value = (Math.atan2(e.y - c, e.x - c) * 180) / Math.PI;
      scratching.value = djNative && Math.hypot(e.x - c, e.y - c) < c * 0.82;
    })
    .onStart(() => {
      // Only once the finger moves, so a tap on the readout stays a tap. The record turns with the
      // finger on the UI thread right away; the sound catches up on the JS side.
      if (scratching.value) {
        held.value = true;
        scheduleOnRN(waveGrab, id, grab(id));
      }
    })
    .onUpdate((e) => {
      const a = (Math.atan2(e.y - c, e.x - c) * 180) / Math.PI;
      let d = a - last.value;
      if (d > 180) d -= 360;
      if (d < -180) d += 360;
      last.value = a;
      if (held.value) scheduleOnRN(waveTo, id, moveGrab(id, d / 200));
      else if (!scratching.value) scheduleOnRN(onTurn, d);
    })
    .onFinalize(() => {
      if (held.value) {
        held.value = false;
        scheduleOnRN(waveRelease, id, djGrabPos[id].value);
      } else if (!scratching.value) scheduleOnRN(onRelease);
      scratching.value = false;
    });

  // Hella Sound jog: a plain platter with a paper rim and a ring of scratch ticks, no glow.
  const ticks = useMemo(() => {
    const out: string[] = [];
    const r1 = c * 0.8;
    const r2 = c * 0.93;
    for (let a = 0; a < 360; a += 8) {
      const t = (a * Math.PI) / 180;
      out.push(`M${c + r1 * Math.cos(t)},${c + r1 * Math.sin(t)} L${c + r2 * Math.cos(t)},${c + r2 * Math.sin(t)}`);
    }
    return out.join(' ');
  }, [c]);
  const ring = size * 0.72;
  const bpm = liveBpm(deck, track);
  const pct = (deck.rate - 1) * 100;

  return (
    <View style={{ width: size, height: size }}>
      <GestureDetector gesture={pan}>
        <View style={{ width: size, height: size }} accessible accessibilityLabel={tr('Винил деки {id}', { id })} accessibilityHint={tr('Крути, чтобы перемотать или подтолкнуть темп')}>
          <Animated.View style={[{ width: size, height: size }, spin]}>
            <Svg width={size} height={size}>
              <Defs>
                <HalftoneDefs id={`ht${id}`} kind={id === 'A' ? 'ink' : 'paper'} />
              </Defs>
              <Circle cx={c} cy={c} r={c - 1.5} fill="#121212" stroke={studio.textPrimary} strokeOpacity={0.85} strokeWidth={2} />
              <Path d={ticks} stroke={studio.textPrimary} strokeOpacity={0.6} strokeWidth={2} />
              {!cover && (
                <Circle
                  cx={c}
                  cy={c}
                  r={ring / 2}
                  fill={`url(#ht${id})`}
                  stroke={studio.textPrimary}
                  strokeOpacity={0.5}
                  strokeWidth={1}
                />
              )}
              <Rect x={c - 2.5} y={3} width={5} height={size * 0.17} rx={2.5} fill={studio.textStrong} />
            </Svg>
            {cover && (
              <>
                <Image
                  source={{ uri: cover }}
                  style={[styles.abs, { left: c - ring / 2, top: c - ring / 2, width: ring, height: ring, borderRadius: ring / 2 }]}
                />
                <View style={[styles.abs, { left: c - 2.5, top: 3, width: 5, height: size * 0.17, borderRadius: 2.5, backgroundColor: studio.textStrong }]} />
              </>
            )}
          </Animated.View>
          {/* Readout (does not turn). */}
          <View
            pointerEvents="box-none"
            style={[
              styles.readout,
              { left: size * 0.21, top: size * 0.21, width: size * 0.58, height: size * 0.58, borderRadius: size, backgroundColor: cover ? 'rgba(10,10,10,0.7)' : 'rgba(10,10,10,0.82)' },
            ]}
          >
            <Text style={styles.rdLabel}>BPM</Text>
            <Pressable onPress={onBpm} hitSlop={6} accessibilityRole="button" accessibilityLabel={tr('BPM деки {id}: {1}', { id, 1: bpm ? bpm.toFixed(1) : tr('нет') })}>
              <Text style={[styles.rdBig, { fontSize: size * 0.15 }]}>
                {bpm ? Math.floor(bpm) : '—'}
                {bpm ? <Text style={{ fontSize: size * 0.075 }}>.{(bpm % 1).toFixed(1).slice(2)}</Text> : null}
              </Text>
            </Pressable>
            <Text style={styles.rdSmall}>
              {(pct >= 0 ? '+' : '') + pct.toFixed(1)}%   <Text style={{ color: studio.textSecondary }}>±8</Text>
            </Text>
            <JogTime id={id} duration={deck.duration || track?.duration || 0} />
            {(deck.loop || deck.roll !== null) && (
              <Text style={styles.loopFlag}>{deck.roll !== null ? tr('РОЛЛ') : tr('ЛУП {beats}', { beats: deck.loop!.beats })}</Text>
            )}
          </View>
        </View>
      </GestureDetector>
    </View>
  );
}

/** Elapsed / remaining in the record's middle: the only part that redraws with the position. */
function JogTime({ id, duration }: { id: DeckId; duration: number }) {
  const tenths = useDjPos((s) => Math.floor(s[id] * 10));
  const elapsed = tenths / 10;
  return (
    <>
      <Text style={[styles.rdSmall, { color: studio.textSecondary, marginTop: 2 }]}>{fmtTime(elapsed, true)}</Text>
      <Text style={styles.rdRemain}>−{fmtTime(Math.max(0, duration - elapsed), true)}</Text>
    </>
  );
}

// ---------------------------------------------------------------------------------------------

/**
 * Pixels per second of the TRACK on a deck's wave: the zoom's pixels per second of real time, divided
 * by the deck's tempo. Both waves then scroll at the same speed and, after SYNC, the beats of A and B
 * stand right above each other (user, 2026-11-28: «волны даже синхронно работают неправильно,
 * неудобно сводить»; before, a deck at −16% scrolled slower and its beats slid away from the other's).
 */
function deckPps(zoom: number, rate: number) {
  const r = Math.round(Math.max(0.5, Math.min(1.5, rate || 1)) * 1000) / 1000;
  return (PPS[zoom] ?? PPS[2]) / r;
}

/** A stand-in wave when the server has no peaks (demo tracks, older server): beats from the BPM. */
function fallbackAmp(s: StemId, t: number, bpm: number, off: number, seed: number) {
  const b = 60 / (bpm || 92);
  const ph = ((((t - off) / b) % 1) + 1) % 1;
  const bar = Math.floor((t - off) / (b * 4));
  const v = 0.75 + 0.25 * Math.sin(bar * 1.7 + seed);
  if (s === 'drums') return (Math.exp(-ph * 7) * 0.9 + 0.12) * v;
  if (s === 'bass') return (0.35 + 0.25 * Math.exp(-((ph + 0.5) % 1) * 4)) * v;
  if (s === 'other') return (0.3 + 0.1 * Math.sin(t * 2.1 + seed)) * v;
  return Math.max(0, Math.sin(t * 0.9 + seed)) * 0.45 * v;
}

const WaveChunk = memo(function WaveChunk({
  i,
  pps,
  height,
  peaks,
  stems,
  mono,
  grid,
  bpm,
  off,
  seed,
  duration,
}: {
  i: number;
  pps: number;
  height: number;
  peaks: Peaks | null;
  stems: Record<StemId, boolean>;
  mono: boolean;
  grid: boolean;
  bpm: number;
  off: number;
  seed: number;
  duration: number;
}) {
  const paths = useMemo(() => {
    const mid = height / 2;
    const d: Record<StemId, string> = { vocals: '', drums: '', bass: '', other: '' };
    const step = 2;
    for (let x = 0; x < CHUNK; x += step) {
      const t = (i * CHUNK + x) / pps;
      if (t > duration) break;
      let acc = 0;
      for (const s of ORDER) {
        if (!stems[s]) continue;
        let a: number;
        if (peaks) {
          const arr = peaks.stems[s];
          a = arr ? (arr[Math.floor(t / peaks.hop)] ?? 0) / 100 : 0;
        } else a = fallbackAmp(s, t, bpm, off, seed);
        const hgt = a * (mid - 2) * 0.5;
        if (hgt < 0.4) continue;
        d[s] += `M${x},${(mid - acc - hgt).toFixed(1)}h${step - 0.4}v${hgt.toFixed(1)}h-${step - 0.4}z`;
        d[s] += `M${x},${(mid + acc).toFixed(1)}h${step - 0.4}v${hgt.toFixed(1)}h-${step - 0.4}z`;
        acc += hgt;
      }
    }
    let g = '';
    let bars = '';
    if (grid && bpm > 30) {
      const b = 60 / bpm;
      const t0 = (i * CHUNK) / pps;
      const t1 = ((i + 1) * CHUNK) / pps;
      for (let k = Math.ceil((t0 - off) / b); off + k * b < t1; k++) {
        if (k < 0) continue;
        const x = (off + k * b - t0) * pps;
        if (k % 4 === 0) bars += `M${x.toFixed(1)},0v${height}`;
        else g += `M${x.toFixed(1)},0v${height}`;
      }
    }
    return { d, g, bars };
  }, [i, pps, height, peaks, stems, grid, bpm, off, seed, duration]);
  return (
    <Svg width={CHUNK} height={height} style={{ position: 'absolute', left: i * CHUNK, top: 0 }}>
      {paths.g ? <Path d={paths.g} stroke="#FFFFFF12" strokeWidth={1} /> : null}
      {paths.bars ? <Path d={paths.bars} stroke="#FFFFFF33" strokeWidth={1} /> : null}
      {ORDER.map((s) => (paths.d[s] ? <Path key={s} d={paths.d[s]} fill={mono ? '#D8D8DE' : stem[s]} /> : null))}
    </Svg>
  );
});

const CUE_COLORS = [stem.vocals, stem.drums, stem.bass, stem.other];

/** The deck's stem waveform scrolling under a fixed playhead. Drag it with a finger. */
export function DeckWave({ id, width, height, deck, track }: { id: DeckId; width: number; height: number; deck: DeckState; track: Track | null }) {
  const zoom = useDj((s) => s.zoom);
  const grid = useDj((s) => s.grid);
  const mono = useDj((s) => s.display === 'mono');
  const pps = deckPps(zoom, deck.rate);
  const pos = useDeckPos(id);
  const strip = useAnimatedStyle(() => ({ transform: [{ translateX: width / 2 - pos.value * pps }] }));
  const bpm = (track?.bpm ?? 0) * deck.mul;
  const off = track?.beatOffset ?? 0;
  const seed = useMemo(() => (track ? track.id.split('').reduce((a, ch) => a + ch.charCodeAt(0), 0) % 10 : 0), [track]);
  const duration = deck.duration || track?.duration || 0;
  // Re-draw only when the playhead enters another chunk, not on every position tick.
  const at = useDjPos((s) => Math.floor((s[id] * pps) / CHUNK));
  const span = Math.ceil(width / CHUNK) + 1;
  const first = Math.max(0, at - span);
  const last = Math.max(first, at + span);
  const chunks: number[] = [];
  for (let i = first; i <= last; i++) chunks.push(i);

  const onPinch = (scale: number) => {
    const z = useDj.getState().zoom;
    const next = scale > 1.25 ? z + 1 : scale < 0.8 ? z - 1 : z;
    setOption({ zoom: Math.max(0, Math.min(PPS.length - 1, next)) });
  };
  // The wave moves with the finger on the UI thread; the sound follows from JS.
  const dragging = useSharedValue(false);
  const drag = Gesture.Pan()
    .minDistance(2)
    .maxPointers(1)
    .onStart(() => {
      dragging.value = true;
      scheduleOnRN(waveGrab, id, grab(id));
    })
    .onChange((e) => {
      if (dragging.value) scheduleOnRN(waveTo, id, moveGrab(id, -e.changeX / pps));
    })
    .onFinalize(() => {
      if (!dragging.value) return;
      dragging.value = false;
      scheduleOnRN(waveRelease, id, djGrabPos[id].value);
    });
  const pinch = Gesture.Pinch().onEnd((e) => {
    scheduleOnRN(onPinch, e.scale);
  });
  const pan = Gesture.Race(pinch, drag);

  const beatS = bpm > 30 ? 60 / bpm : 0.5;
  return (
    <GestureDetector gesture={pan}>
      <View style={{ width, height, overflow: 'hidden' }} accessible accessibilityLabel={tr('Волна деки {id}, двигай пальцем', { id })}>
        {track ? (
          <Animated.View style={[{ position: 'absolute', left: 0, top: 0, height, width: 1 }, strip]}>
            {chunks.map((i) => (
              <WaveChunk
                key={i}
                i={i}
                pps={pps}
                height={height}
                peaks={deck.peaks}
                stems={deck.stems}
                mono={mono}
                grid={grid}
                bpm={bpm}
                off={off}
                seed={seed}
                duration={duration}
              />
            ))}
            {deck.loop && (
              <View
                style={{
                  position: 'absolute',
                  top: 0,
                  height,
                  left: deck.loop.start * pps,
                  width: deck.loop.beats * beatS * pps,
                  backgroundColor: '#FFFFFF14',
                  borderLeftWidth: 1,
                  borderRightWidth: 1,
                  borderColor: '#FFFFFFAA',
                }}
              />
            )}
            {deck.cues.map((c, i) =>
              c == null ? null : (
                <View key={i} style={{ position: 'absolute', top: 0, height, left: c * pps - 1, width: 2, backgroundColor: CUE_COLORS[i] }}>
                  <View style={[styles.cueTip, { borderTopColor: CUE_COLORS[i] }]} />
                </View>
              ),
            )}
          </Animated.View>
        ) : (
          <Text style={styles.empty}>{tr('Выбери трек на деку')}{' '}{id}</Text>
        )}
        {/* Played part dimmed. */}
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: width / 2, height, backgroundColor: 'rgba(7,7,10,0.45)' }} />
        <Text style={styles.tag}>{id}</Text>
      </View>
    </GestureDetector>
  );
}

/** Beat ticks of both decks, one row each, so you can see the beats line up after SYNC. */
export function BeatTicks({ width, height }: { width: number; height: number }) {
  return (
    <View style={{ width, height, overflow: 'hidden' }} pointerEvents="none">
      <TickRow id="A" width={width} height={height / 2} />
      <TickRow id="B" width={width} height={height / 2} />
    </View>
  );
}

function TickRow({ id, width, height }: { id: DeckId; width: number; height: number }) {
  const zoom = useDj((s) => s.zoom);
  const deck = useDj((s) => s.decks[id]);
  const track = useTrack(deck.trackId);
  const pps = deckPps(zoom, deck.rate);
  const pos = useDeckPos(id);
  const strip = useAnimatedStyle(() => ({ transform: [{ translateX: width / 2 - pos.value * pps }] }));
  const bpm = (track?.bpm ?? 0) * deck.mul;
  const off = track?.beatOffset ?? 0;
  // Re-plan the ticks every couple of seconds of travel, not every position update.
  const seg = useDjPos((s) => Math.floor(s[id] / 2));
  const path = useMemo(() => {
    if (!track || bpm < 30) return { beats: '', bars: '', x0: 0, w: 1 };
    const b = 60 / bpm;
    const t0 = Math.max(0, seg * 2 - width / pps - 2);
    const t1 = seg * 2 + width / pps + 4;
    let beats = '';
    let bars = '';
    for (let k = Math.ceil((t0 - off) / b); off + k * b < t1; k++) {
      if (k < 0) continue;
      const x = ((off + k * b - t0) * pps).toFixed(1);
      if (k % 4 === 0) bars += `M${x},2v${height - 4}`;
      else beats += `M${x},4v${height - 8}`;
    }
    return { beats, bars, x0: t0 * pps, w: (t1 - t0) * pps };
  }, [track, bpm, off, pps, width, height, seg]);
  return (
    <View style={{ width, height, overflow: 'hidden' }}>
      <Animated.View style={[{ position: 'absolute', top: 0, left: 0, width: 1, height }, strip]}>
        <Svg width={path.w} height={height} style={{ position: 'absolute', left: path.x0 }}>
          {path.beats ? <Path d={path.beats} stroke="#FFFFFF59" strokeWidth={2} /> : null}
          {path.bars ? <Path d={path.bars} stroke="#FFFFFFD9" strokeWidth={2} /> : null}
        </Svg>
      </Animated.View>
    </View>
  );
}

export function useTrack(id: string | null) {
  return useStore((s) => (id ? (s.tracks.find((t) => t.id === id) ?? null) : null));
}

/** The whole track in one line; tap or drag to move through it. */
export function Overview({ id, width, height, deck }: { id: DeckId; width: number; height: number; deck: DeckState }) {
  const pos = useDeckPos(id);
  const duration = deck.duration || 1;
  const head = useAnimatedStyle(() => ({ transform: [{ translateX: Math.min(width - 2, (pos.value / duration) * width) }] }));
  const bars = useMemo(() => {
    const n = Math.max(10, Math.floor(width / 2.5));
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      let a = 0;
      if (deck.peaks) {
        const t = (i / n) * duration;
        STEM_ORDER.forEach((s) => {
          const arr = deck.peaks!.stems[s];
          if (arr && deck.stems[s]) a += (arr[Math.floor(t / deck.peaks!.hop)] ?? 0) / 100;
        });
        a = Math.min(1, a / 2);
      } else a = 0.35 + 0.3 * Math.abs(Math.sin(i * 0.37)) + 0.2 * Math.abs(Math.sin(i * 0.11));
      out.push(a);
    }
    return out;
  }, [width, deck.peaks, deck.stems, duration]);
  // The playhead follows the finger on the UI thread; the deck seeks once on release (a seek per
  // frame restarted all four stems 60 times a second).
  const go = (t: number) => {
    if (useDj.getState().decks[id].trackId) seekDeck(id, t);
    letGo(id);
  };
  const g = Gesture.Pan()
    .minDistance(0)
    .onBegin((e) => {
      holdAt(id, Math.max(0, Math.min(1, e.x / width)) * duration);
    })
    .onChange((e) => {
      holdAt(id, Math.max(0, Math.min(1, e.x / width)) * duration);
    })
    .onFinalize(() => {
      scheduleOnRN(go, djGrabPos[id].value);
    });
  const d = bars.map((a, i) => `M${i * 2.5},${((1 - a) * height) / 2}v${Math.max(1, a * height)}`).join('');
  return (
    <GestureDetector gesture={g}>
      <View style={{ width, height }} accessible accessibilityLabel={tr('Весь трек, тапни или веди, чтобы перемотать')}>
        <Svg width={width} height={height}>
          <Path d={d} stroke="#C9C9D2" strokeOpacity={0.75} strokeWidth={1.4} />
        </Svg>
        <Animated.View style={[{ position: 'absolute', left: 0, top: -1, width: 2, height: height + 2, backgroundColor: studio.textStrong }, head]} />
      </View>
    </GestureDetector>
  );
}

// ---------------------------------------------------------------------------------------------

/** Channel fader (volume or tempo), metal cap on a slotted track. */
export function DjFader({ value, onChange, height, center }: { value: number; onChange: (v: number) => void; height: number; center?: boolean }) {
  const CAP = 22;
  const { v, gesture } = useSlider({ value, onChange, axis: 'y', length: height - CAP, invert: true });
  const cap = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - v.value) * (height - CAP) }] }));
  return (
    <GestureDetector gesture={gesture}>
      <View style={{ width: 40, height, alignItems: 'center' }} accessible accessibilityRole="adjustable">
        <View style={[styles.slot, { height: height - 8 }]} />
        {center && <View style={{ position: 'absolute', top: height / 2, left: 6, right: 6, height: 1, backgroundColor: studio.textSecondary }} />}
        <Animated.View style={[styles.cap, cap]}>
          <View style={styles.capLine} />
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

export function Crossfader({ value, onChange, width }: { value: number; onChange: (v: number) => void; width: number }) {
  const W = 26;
  const { v, gesture } = useSlider({ value, onChange, axis: 'x', length: width - W });
  const cap = useAnimatedStyle(() => ({ transform: [{ translateX: v.value * (width - W) }] }));
  return (
    <GestureDetector gesture={gesture}>
      <View style={{ width, height: 40, justifyContent: 'center' }} accessible accessibilityRole="adjustable" accessibilityLabel={tr('Кроссфейдер')}>
        <View style={styles.xfTrack}>
          <View style={styles.xfMid} />
        </View>
        <Text style={[styles.xfEnd, { left: 4 }]}>A</Text>
        <Text style={[styles.xfEnd, { right: 4 }]}>B</Text>
        <Animated.View style={[styles.xfCap, cap]}>
          <View style={styles.xfLine} />
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = themed(() => StyleSheet.create({
  abs: { position: 'absolute', left: 0, top: 0 },
  readout: { position: 'absolute', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#EDEBE633' },
  rdLabel: { ...font.display, fontSize: 9, letterSpacing: 2, color: studio.textSecondary },
  rdBig: { ...font.numeric, color: studio.textStrong, fontVariant: ['tabular-nums'], letterSpacing: -1 },
  rdSmall: { ...font.mono, fontSize: 9.5, color: studio.textPrimary, fontVariant: ['tabular-nums'] },
  rdRemain: { fontFamily: 'JetBrainsMono_600SemiBold', fontSize: 12, color: studio.textStrong, fontVariant: ['tabular-nums'] },
  loopFlag: {
    position: 'absolute',
    bottom: '10%',
    ...font.display,
    fontSize: 9,
    letterSpacing: 1.5,
    color: studio.onPrimary,
    backgroundColor: studio.primary,
    borderRadius: 4,
    paddingHorizontal: 4,
    overflow: 'hidden',
  },
  tag: { position: 'absolute', left: 6, top: 4, ...font.display, fontSize: 10, letterSpacing: 1.5, color: studio.textSecondary },
  empty: { position: 'absolute', alignSelf: 'center', top: '40%', ...font.regular, fontSize: 12, color: studio.textMuted, left: 0, right: 0, textAlign: 'center' },
  cueTip: { position: 'absolute', top: 0, left: -4, width: 0, height: 0, borderLeftWidth: 5, borderRightWidth: 5, borderTopWidth: 6, borderLeftColor: 'transparent', borderRightColor: 'transparent' },
  slot: { position: 'absolute', top: 4, width: 14, borderRadius: 7, backgroundColor: '#111111', borderWidth: 1, borderColor: '#FFFFFF14' },
  cap: { position: 'absolute', top: 0, width: 40, height: 22, borderRadius: 4, backgroundColor: studio.textPrimary, alignItems: 'center', justifyContent: 'center' },
  capLine: { width: 22, height: 2, backgroundColor: '#0A0A0A88' },
  xfTrack: { height: 22, borderRadius: 11, backgroundColor: '#111111', borderWidth: 1, borderColor: '#FFFFFF14', alignItems: 'center', justifyContent: 'center' },
  xfMid: { width: 1, height: 14, backgroundColor: studio.textSecondary },
  xfEnd: { position: 'absolute', top: -2, ...font.display, fontSize: 9, letterSpacing: 1.5, color: studio.textMuted },
  xfCap: { position: 'absolute', left: 0, top: 3, width: 26, height: 34, borderRadius: 4, backgroundColor: studio.primary, alignItems: 'center', justifyContent: 'center' },
  xfLine: { width: 2, height: 18, backgroundColor: '#0A0A0A88' },
}));
