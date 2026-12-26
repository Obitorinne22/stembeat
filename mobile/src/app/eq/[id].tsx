// «Эквалайзер»: 10 bands on the whole mix with a live spectrum behind a drawn curve. Drag anywhere
// on the graph: the nearest band follows the finger (sweep sideways to grab the next one), double tap
// resets a band. The knobs and the curve move on the UI thread every frame; the sound follows within
// a frame on the native engine; the store gets the value when the finger lifts. The same numbers go
// into the exported file (lib/tools.ts exportFx → backend audio.Fx.eq), so what you hear is what you save.
import { useLocalSearchParams } from 'expo-router';
import { Pause, Play, RotateCcw } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedProps,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { Backdrop } from '@/components/Backdrop';
import { CoverDisc } from '@/components/CoverDisc';
import { DockPanel } from '@/components/DockPanel';
import { Grabber } from '@/components/Grabber';
import { Toggle } from '@/components/Toggle';
import { PullScreen, PullStrip, usePull, usePullBody } from '@/components/pull';
import { useTopInset } from '@/components/useTopInset';
import { useBeatPulse } from '@/lib/beat';
import {
  EQ_FREQS,
  EQ_LABELS,
  EQ_PRESETS,
  EQ_RANGE,
  eqAt,
  eqCurve,
  eqOf,
  freqToX,
  presetOf,
  type EqSettings,
} from '@/lib/eq';
import { coverUri } from '@/lib/files';
import { liveEq, load, outputLatency, play, readSpectrum, toggle, usePlayer } from '@/lib/player';
import { BARS, meterFrame } from '@/lib/spectrum';
import { toolsOf, useStore } from '@/lib/store';
import { dock, font, GUTTER, spacing, studio, themed, tint } from '@/theme';
import { tr } from '@/lib/i18n';

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** Points on the drawn curve, log-spaced 20 Hz..20 kHz. */
const POINTS = 96;
/** Spectrum bars. */
const SILENT: number[] = Array.from({ length: BARS }, () => 0);
/** The graph shows ±SCALE dB, a little more than the ±12 a band can do, so the knobs never touch the edge. */
const SCALE = EQ_RANGE + 3;
const GRID_DB = [12, 6, 0, -6, -12];
const fmtDb = (g: number) => `${g > 0 ? '+' : g < 0 ? '−' : ''}${Math.abs(g).toFixed(1)}`;

export default function EqScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const track = useStore((s) => s.tracks.find((t) => t.id === id));
  const setTools = useStore((s) => s.setTools);
  const playing = usePlayer((p) => p.playing);
  const trackId = usePlayer((p) => p.trackId);
  const native = usePlayer((p) => p.engine === 'native');
  const topInset = useTopInset();
  const { width, height } = useWindowDimensions();

  const saved = eqOf(track ? toolsOf(track).eq : undefined);
  const [eq, setEq] = useState<EqSettings>(saved);
  const [active, setActive] = useState(-1);
  // The screen keeps its own copy while open and writes the store on release / pick, so a drag
  // never re-renders the lists behind it.
  const eqRef = useRef(saved);

  const gains = useSharedValue<number[]>(saved.gains);
  const on = useSharedValue(saved.on ? 1 : 0);
  const loaded = !!track && trackId === track.id;
  const isPlaying = loaded && playing;

  const commit = useCallback(
    (next: EqSettings) => {
      setEq(next);
      eqRef.current = next;
      if (track) setTools(track.id, { eq: next });
      if (track) liveEq(track.id, next);
    },
    [setTools, track],
  );

  // The finger moves a band: sound now, readout ~25×/s, store on release.
  const lastText = useRef(0);
  // Pull the top strip (grabber + title) down to close, like every sheet in the app. The graph
  // below keeps every drag for the bands.
  const pull = usePull();
  const onLive = useCallback(
    (band: number, g: number[], final: boolean) => {
      const next = { ...eqRef.current, on: true, gains: g, preset: '' };
      if (track) liveEq(track.id, next);
      const now = Date.now();
      if (final) {
        commit(next);
        setActive(-1);
      } else if (now - lastText.current > 40) {
        lastText.current = now;
        setActive(band);
        setEq(next);
        eqRef.current = next;
      }
    },
    [commit, track],
  );

  if (!track) return null;

  const pick = (presetId: string) => {
    const p = presetOf(presetId);
    if (!p) return;
    const next = { ...eq, on: true, gains: [...p.gains], preset: p.id };
    gains.value = next.gains;
    on.value = 1;
    commit(next);
  };
  const setOn = (v: boolean) => {
    on.value = v ? 1 : 0;
    commit({ ...eq, on: v });
  };
  const reset = () => pick('flat');

  const graphW = width - GUTTER * 2;
  const preset = presetOf(eq.preset);
  const big =
    active >= 0
      ? tr('{0} дБ', { 0: fmtDb(eq.gains[active]) })
      : !eq.on
        ? tr('Без эквалайзера')
        : (preset ? tr(preset.label) : tr('Свой звук'));
  const small =
    active >= 0
      ? tr('{0} Гц', { 0: tr(EQ_LABELS[active]) })
      : !eq.on
          ? tr('включи, чтобы слышать настройку')
          : (preset ? tr(preset.note) : tr('твоя кривая'));

  return (
    <PullScreen pull={pull}>
      <Backdrop uri={coverUri(track)} seed={track.id} />

      <PullStrip pull={pull} style={{ paddingTop: topInset }}>
        <Grabber label={tr('Закрыть эквалайзер')} onClose={pull.close} style={{ marginTop: spacing[1] }} />
        <View style={styles.top}>
          <Text style={styles.title}>{tr('Эквалайзер')}</Text>
          <Toggle value={eq.on} onValueChange={setOn} accessibilityLabel={tr('Эквалайзер')} />
        </View>
      </PullStrip>

      <View style={styles.trackRow}>
        <View style={styles.trackPill}>
          <CoverDisc uri={coverUri(track)} size={30} />
          <Text numberOfLines={1} style={styles.trackTitle}>
            {track.title}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isPlaying ? tr('Пауза') : tr('Играть')}
          disabled={track.status !== 'done'}
          onPress={() => {
            // Opened from home the track may not be in the player yet: load it and play.
            if (loaded) toggle();
            else {
              load(track);
              void play();
            }
          }}
          style={[styles.round, { width: 46, height: 46, borderRadius: 23 }, track.status !== 'done' && { opacity: 0.4 }]}
        >
          {isPlaying ? (
            <Pause size={18} color={studio.textPrimary} fill={studio.textPrimary} />
          ) : (
            <Play size={18} color={studio.textPrimary} fill={studio.textPrimary} />
          )}
        </Pressable>
      </View>

      {/* The big readout: the dragged band while a finger is on the graph, otherwise the preset. */}
      <View style={styles.readout}>
        <Text style={styles.readoutBig}>{big}</Text>
        <Text numberOfLines={1} style={styles.readoutSub}>
          {small}
        </Text>
      </View>

      <EqGraph
        width={graphW}
        height={Math.max(200, Math.min(400, height - 480))}
        gains={gains}
        on={on}
        native={native}
        playing={isPlaying}
        bpm={track.bpm}
        beatOffset={track.beatOffset}
        onLive={onLive}
      />

      <View style={{ flex: 1 }} />

      {/* Glass panel at the bottom, like in every tool. */}
      <DockPanel style={styles.sheet}>
        {/* The presets run to the panel's own edges, which are the screen's, and are simply cut there:
            a fade left a milky smear on the black chip (user, 2026-12-25). */}
        <View style={styles.chipsClip}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
            style={{ flexGrow: 0 }}
          >
          {EQ_PRESETS.map((p) => {
            const sel = eq.preset === p.id;
            return (
              <Pressable
                key={p.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: sel }}
                accessibilityHint={tr(p.note)}
                onPress={() => pick(p.id)}
                style={[styles.chip, sel && styles.chipOn]}
              >
                <Text style={[styles.chipText, sel && { color: dock.onInk }]}>{tr(p.label)}</Text>
              </Pressable>
            );
          })}
          </ScrollView>
        </View>

        <View style={styles.option}>
          <View style={{ flex: 1 }}>
            <Text style={styles.optionTitle}>{tr('Авто-громкость')}</Text>
            <Text style={styles.optionSub}>
              {native ? tr('Подъём полос не перегружает звук') : tr('В Expo Go эквалайзер слышно в сохранённом файле')}
            </Text>
          </View>
          <Toggle onLight accessibilityLabel={tr('Авто-громкость')} value={eq.autoGain} onValueChange={(v) => commit({ ...eq, autoGain: v })} />
        </View>

        <View style={styles.bottom}>
          <Pressable accessibilityRole="button" accessibilityLabel={tr('Сбросить')} hitSlop={6} onPress={reset} style={styles.resetBtn}>
            <RotateCcw size={20} color={dock.textPrimary} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={tr('Готово')} onPress={pull.close} style={styles.done}>
            <Text style={[styles.softText, { color: dock.onInk }]}>{tr('Готово')}</Text>
          </Pressable>
        </View>
      </DockPanel>
    </PullScreen>
  );
}

type Finger = { id: number; band: number; gain: number; y: number };

type GraphProps = {
  width: number;
  height: number;
  gains: SharedValue<number[]>;
  on: SharedValue<number>;
  native: boolean;
  playing: boolean;
  bpm: number | null;
  beatOffset?: number | null;
  onLive: (band: number, gains: number[], final: boolean) => void;
};

function EqGraph({ width: W, height: H, gains, on, native, playing, bpm, beatOffset, onLive }: GraphProps) {
  const body = usePullBody();
  const mid = H / 2;
  const half = H / 2 - 10;
  const bandX = useMemo(() => EQ_FREQS.map((f) => freqToX(f) * W), [W]);
  /** Fingers on the graph: the band each one holds, its gain and the finger's height at the start. */
  const fingers = useSharedValue<Finger[]>([]);
  const target = useSharedValue<number[]>(SILENT);
  const meter = useSharedValue({ level: SILENT, moving: false });
  const pulse = useBeatPulse(bpm, beatOffset, playing);

  // Live spectrum: the engine's analysers are read ~40×/s on the JS thread; the bars move on the UI
  // thread on every frame. Readings wait as long as the sound itself takes to reach the ear
  // (Bluetooth headphones are the late ones), so the bars hit together with the beat.
  useEffect(() => {
    if (!native) return;
    const waiting: { due: number; bars: number[] }[] = [];
    const tick = () => {
      const now = Date.now();
      const bars = readSpectrum();
      if (!bars) {
        waiting.length = 0;
        if (target.get().some((x) => x > 0)) target.set(SILENT);
        return;
      }
      waiting.push({ due: now + Math.min(400, Math.max(0, outputLatency() * 1000)), bars });
      let show: number[] | null = null;
      while (waiting.length && waiting[0].due <= now) show = waiting.shift()!.bars;
      if (show) target.set(show);
    };
    const timer = setInterval(tick, 25);
    return () => clearInterval(timer);
  }, [native, target]);

  useFrameCallback((f) => {
    const m = meter.value;
    const level = m.level.slice();
    const moving = meterFrame(target.value, level, Math.min(50, f.timeSincePreviousFrame ?? 16));
    if (moving || m.moving) meter.value = { level, moving };
  }, native);

  const yOf = (db: number) => {
    'worklet';
    return mid - (db / SCALE) * half;
  };

  const curve = useDerivedValue(() => {
    const c = eqCurve(gains.value, POINTS);
    let line = '';
    for (let i = 0; i < POINTS; i++) {
      const x = (i / (POINTS - 1)) * W;
      const db = on.value ? c[i] : 0;
      line += `${i ? 'L' : 'M'}${x.toFixed(1)} ${yOf(db).toFixed(1)} `;
    }
    return line;
  });

  // Where the curve really is at each band: the knobs sit on the line, not beside it, even where
  // neighbouring bands add up.
  const atBands = useDerivedValue(() => {
    const g = gains.value;
    const out: number[] = [];
    for (let i = 0; i < g.length; i++) out.push(on.value ? eqAt(g, EQ_FREQS[i]) : 0);
    return out;
  });

  const lineProps = useAnimatedProps(() => ({ d: curve.value }));
  const fillProps = useAnimatedProps(() => ({ d: `${curve.value}L${W} ${mid} L0 ${mid} Z` }));
  // The glow breathes with the beat while the track plays.
  const glowProps = useAnimatedProps(() => ({
    d: curve.value,
    strokeOpacity: (on.value ? 0.06 : 0.02) + (on.value ? 0.2 : 0) * pulse.value,
  }));
  // Bars are thick round-ended strokes, one path for all of them. No peak marks over them: they read
  // as stray dashes (user, 2026-12-25).
  const bw = W / BARS;
  const thick = Math.max(2, bw - 2);
  const barTop = (v: number) => {
    'worklet';
    return H - thick / 2 - v * (H - 18);
  };
  const specProps = useAnimatedProps(() => {
    const s = meter.value.level;
    let d = '';
    for (let b = 0; b < BARS; b++) {
      if (s[b] < 0.01) continue;
      d += `M${((b + 0.5) * bw).toFixed(1)} ${H} V${barTop(s[b]).toFixed(1)} `;
    }
    return { d: d || 'M0 0' };
  });
  const report = (band: number, final: boolean) => {
    'worklet';
    scheduleOnRN(onLive, band, gains.value, final);
  };

  const nearest = (x: number) => {
    'worklet';
    let best = 0;
    for (let i = 1; i < bandX.length; i++) if (Math.abs(bandX[i] - x) < Math.abs(bandX[best] - x)) best = i;
    return best;
  };

  // The gesture callbacks are worklets that run on the UI thread when the finger moves, not during
  // render; the React Compiler lint cannot tell (same as components/useSlider.ts).
  /* eslint-disable react-hooks/immutability */
  // A finger holds the band it touched until it lets go, however far it slides (user, 2026-12-25:
  // «зафиксировал палец на одном кружочке, то ты только его регулируешь»). Every finger has its own
  // band, so two hands can move two at once.
  const pan = Gesture.Pan()
    .minDistance(0)
    .onTouchesDown((e) => {
      const held = fingers.value.slice();
      for (const t of e.changedTouches) {
        const b = nearest(t.x);
        if (held.some((h) => h.id === t.id || h.band === b)) continue;
        held.push({ id: t.id, band: b, gain: gains.value[b], y: t.y });
      }
      fingers.value = held;
    })
    .onTouchesMove((e) => {
      let next: number[] | null = null;
      let moved = -1;
      for (const t of e.changedTouches) {
        const h = fingers.value.find((x) => x.id === t.id);
        if (!h) continue;
        const g = Math.round(Math.max(-EQ_RANGE, Math.min(EQ_RANGE, h.gain - ((t.y - h.y) / half) * SCALE)) * 2) / 2;
        if (g === (next ?? gains.value)[h.band]) continue;
        next = next ?? gains.value.slice();
        next[h.band] = g;
        moved = h.band;
      }
      if (!next) return;
      gains.value = next;
      if (!on.value) on.value = 1;
      report(moved, false);
    })
    .onTouchesUp((e) => {
      const left = fingers.value.filter((h) => !e.changedTouches.some((t) => t.id === h.id));
      const gone = fingers.value.find((h) => !left.includes(h));
      fingers.value = left;
      if (gone) report(gone.band, true);
    })
    .onFinalize(() => {
      // Taken away by the system (a call, the edge of the screen): what is set stays set.
      const h = fingers.value[0];
      fingers.value = [];
      if (h) report(h.band, true);
    });

  if (body) pan.blocksExternalGesture(body);

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((e) => {
      const b = nearest(e.x);
      const next = gains.value.slice();
      next[b] = 0;
      gains.value = next;
      report(b, true);
    });

  const gesture = Gesture.Simultaneous(pan, doubleTap);
  /* eslint-enable react-hooks/immutability */

  return (
    <View style={{ marginHorizontal: GUTTER, marginTop: spacing[2] }}>
      <GestureDetector gesture={gesture}>
        <View
          accessible
          accessibilityLabel={tr('График эквалайзера')}
          accessibilityHint={tr('Проведи пальцем вверх или вниз, чтобы поднять или опустить полосу')}
          style={{ width: W, height: H }}
        >
          <Svg width={W} height={H}>
            <Defs>
              <LinearGradient id="eqFill" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={studio.textStrong} stopOpacity={0.2} />
                <Stop offset="0.5" stopColor={studio.textStrong} stopOpacity={0.02} />
                <Stop offset="1" stopColor={studio.textStrong} stopOpacity={0.2} />
              </LinearGradient>
              <LinearGradient id="eqSpec" gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={0} y2={H}>
                <Stop offset="0" stopColor={studio.textPrimary} stopOpacity={0.5} />
                <Stop offset="0.5" stopColor={studio.textPrimary} stopOpacity={0.28} />
                <Stop offset="1" stopColor={studio.textPrimary} stopOpacity={0.07} />
              </LinearGradient>
            </Defs>
            {bandX.map((x, i) => (
              <Line key={i} x1={x} x2={x} y1={0} y2={H} stroke={studio.textPrimary} strokeOpacity={0.05} />
            ))}
            {GRID_DB.map((db) => (
              <Line
                key={db}
                x1={0}
                x2={W}
                y1={mid - (db / SCALE) * half}
                y2={mid - (db / SCALE) * half}
                stroke={studio.textPrimary}
                strokeOpacity={db === 0 ? 0.2 : 0.06}
                strokeDasharray={db === 0 ? undefined : '2 5'}
              />
            ))}
            <AnimatedPath animatedProps={specProps} stroke="url(#eqSpec)" strokeWidth={thick} strokeLinecap="round" fill="none" />
            <AnimatedPath animatedProps={fillProps} fill="url(#eqFill)" />
            <AnimatedPath animatedProps={glowProps} stroke={studio.textStrong} strokeWidth={10} fill="none" strokeLinecap="round" strokeLinejoin="round" />
            <AnimatedPath animatedProps={lineProps} stroke={studio.textStrong} strokeWidth={2.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
          {/* Labels as RN Text (system face): SVG text fell back to a serif. */}
          {GRID_DB.filter((db) => db !== 0).map((db) => (
            <Text
              key={`t${db}`}
              pointerEvents="none"
              style={[styles.dbMark, { top: mid - (db / SCALE) * half - 14 }]}
            >
              {db > 0 ? `+${db}` : `${db}`}
            </Text>
          ))}
          {EQ_FREQS.map((f, i) => (
            <Knob key={f} i={i} x={bandX[i]} gains={gains} level={atBands} on={on} fingers={fingers} yOf={yOf} />
          ))}
        </View>
      </GestureDetector>
      <View style={[styles.hzRow, { width: W }]}>
        {EQ_FREQS.map((hz, i) => (
          <Text key={hz} style={[styles.hz, { left: bandX[i] - 16 }]}>
            {tr(EQ_LABELS[i])}
          </Text>
        ))}
      </View>
    </View>
  );
}

const KNOB = 16;

function Knob({
  i,
  x,
  gains,
  level,
  on,
  fingers,
  yOf,
}: {
  i: number;
  x: number;
  gains: SharedValue<number[]>;
  level: SharedValue<number[]>;
  on: SharedValue<number>;
  fingers: SharedValue<Finger[]>;
  yOf: (db: number) => number;
}) {
  // Read here, not in the worklet: it would keep the colours of the first theme it saw.
  const { textStrong, backgroundBody, outline } = studio;
  const style = useAnimatedStyle(() => {
    const sel = fingers.value.some((h) => h.band === i);
    const g = on.value ? gains.value[i] : 0;
    const y = yOf(Math.max(-SCALE + 0.6, Math.min(SCALE - 0.6, level.value[i] ?? 0)));
    // Paper dots on the line; a flat band is a ring, the dragged one grows a soft halo.
    const moved = Math.abs(g) >= 0.25;
    return {
      transform: [{ translateX: x - KNOB / 2 }, { translateY: y - KNOB / 2 }, { scale: sel ? 1.5 : 1 }],
      backgroundColor: moved || sel ? textStrong : backgroundBody,
      borderColor: sel ? outline : textStrong,
      borderWidth: sel ? 4 : 2,
    };
  });
  return <Animated.View pointerEvents="none" style={[styles.knob, style]} />;
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: studio.backgroundBody },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingHorizontal: GUTTER, paddingBottom: spacing[2] },
  title: { ...font.heavy, flex: 1, fontSize: 28, letterSpacing: -0.6, color: studio.textStrong },
  round: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: tint(0.12),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: studio.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trackRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], paddingHorizontal: GUTTER, marginTop: spacing[2] },
  trackPill: {
    flex: 1,
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 8,
    paddingRight: 16,
    borderRadius: 23,
    backgroundColor: tint(0.12),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: studio.outline,
  },
  trackTitle: { ...font.semibold, flex: 1, fontSize: 16, color: studio.textStrong },
  readout: { alignItems: 'center', marginTop: spacing[5], gap: 2 },
  readoutBig: { ...font.heavy, fontSize: 30, letterSpacing: -0.8, color: studio.textStrong, fontVariant: ['tabular-nums'] },
  readoutSub: { ...font.regular, fontSize: 15, color: studio.textSecondary },
  knob: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  dbMark: { ...font.medium, position: 'absolute', right: 2, fontSize: 10, color: studio.textMuted, fontVariant: ['tabular-nums'] },
  hzRow: { height: 16, marginTop: 8 },
  hz: { ...font.medium, position: 'absolute', width: 32, textAlign: 'center', fontSize: 11, color: studio.textSecondary },
  // DockPanel gives the shape (edge to edge, top corners 30, bottom inset); rows here keep the gutter.
  sheet: { marginTop: spacing[4], paddingVertical: spacing[4], paddingHorizontal: 0, gap: spacing[4] },
  chipsClip: { overflow: 'hidden' },
  chips: { gap: spacing[2], paddingHorizontal: spacing[4] },
  chip: {
    justifyContent: 'center',
    height: 38,
    paddingHorizontal: 16,
    borderRadius: 20,
    backgroundColor: dock.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: dock.hairline,
  },
  chipOn: { backgroundColor: dock.ink, borderColor: dock.ink },
  chipText: { ...font.semibold, fontSize: 15, color: dock.textPrimary },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingHorizontal: spacing[4] },
  optionTitle: { ...font.semibold, fontSize: 16, color: dock.textPrimary },
  optionSub: { ...font.regular, fontSize: 13, color: dock.textSecondary, marginTop: 1 },
  bottom: { flexDirection: 'row', gap: spacing[2], paddingHorizontal: spacing[4] },
  softText: { ...font.semibold, fontSize: 16, color: dock.textPrimary },
  resetBtn: { width: 50, height: 50, borderRadius: 25, backgroundColor: dock.highlight, alignItems: 'center', justifyContent: 'center' },
  done: { flex: 1, height: 50, borderRadius: 25, backgroundColor: dock.ink, alignItems: 'center', justifyContent: 'center' },
}));
