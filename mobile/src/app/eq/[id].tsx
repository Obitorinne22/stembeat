// «Эквалайзер»: 10 bands on the whole mix with a live spectrum behind a drawn curve. Drag anywhere
// on the graph: the nearest band follows the finger (sweep sideways to grab the next one), double tap
// resets a band. The knobs and the curve move on the UI thread every frame; the sound follows within
// a frame on the native engine; the store gets the value when the finger lifts. The same numbers go
// into the exported file (lib/tools.ts exportFx → backend audio.Fx.eq), so what you hear is what you save.
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronDown, Pause, Play, RotateCcw } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedProps,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { CoverDisc } from '@/components/CoverDisc';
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
import { liveEq, readSpectrum, toggle, usePlayer } from '@/lib/player';
import { toolsOf, useStore } from '@/lib/store';
import { GUTTER, spacing, stem, studio, type } from '@/theme';

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** Points on the drawn curve, log-spaced 20 Hz..20 kHz. */
const POINTS = 96;
/** Spectrum bars. */
const BARS = 48;
/** The graph shows ±SCALE dB, a little more than the ±12 a band can do, so the knobs never touch the edge. */
const SCALE = EQ_RANGE + 3;
const GRID_DB = [12, 6, 0, -6, -12];
/** Frequency labels under the graph. */
const GRID_HZ: [number, string][] = [
  [50, '50'],
  [100, '100'],
  [200, '200'],
  [500, '500'],
  [1000, '1к'],
  [2000, '2к'],
  [5000, '5к'],
  [10000, '10к'],
];
/** What each part of the range is, in a rapper's words, colored like the stem that lives there. */
const ZONES: { from: number; to: number; label: string; color: string }[] = [
  { from: 20, to: 120, label: 'Саб', color: stem.bass },
  { from: 120, to: 500, label: 'Тело', color: stem.drums },
  { from: 500, to: 4000, label: 'Голос', color: stem.vocals },
  { from: 4000, to: 20000, label: 'Воздух', color: stem.other },
];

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
  const [comparing, setComparing] = useState(false);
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
  const compare = (hold: boolean) => {
    setComparing(hold);
    on.value = hold ? 0 : eq.on ? 1 : 0;
    liveEq(track.id, eq, hold);
  };

  const graphW = width - GUTTER * 2;
  const preset = presetOf(eq.preset);
  const readout =
    active >= 0
      ? `${EQ_LABELS[active]} Гц  ${fmtDb(eq.gains[active])} дБ`
      : comparing
        ? 'Без эквалайзера'
        : preset
          ? `${preset.label} · ${preset.note}`
          : 'Свой звук';

  return (
    <SafeAreaView edges={['bottom']} style={[styles.root, { paddingTop: topInset }]}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="Закрыть" hitSlop={12} onPress={() => router.back()} style={styles.round}>
          <ChevronDown size={22} color={studio.textPrimary} />
        </Pressable>
        <Text style={[type.title, { fontSize: 22, lineHeight: 26, flex: 1, textAlign: 'center' }]}>Эквалайзер</Text>
        <Switch
          accessibilityLabel="Эквалайзер включён"
          value={eq.on}
          onValueChange={setOn}
          trackColor={{ true: studio.red, false: '#2A2A2A' }}
          thumbColor={studio.textStrong}
        />
      </View>

      <View style={styles.trackRow}>
        <CoverDisc uri={coverUri(track)} seed={track.id} size={40} />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={type.bodyStrong}>
            {track.title}
          </Text>
          <Text numberOfLines={1} style={[type.caption, { fontVariant: ['tabular-nums'] }]}>
            {readout}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isPlaying ? 'Пауза' : 'Играть'}
          disabled={!loaded}
          onPress={toggle}
          style={[styles.play, !loaded && { opacity: 0.4 }]}
        >
          {isPlaying ? <Pause size={20} color={studio.onPrimary} fill={studio.onPrimary} /> : <Play size={20} color={studio.onPrimary} fill={studio.onPrimary} />}
        </Pressable>
      </View>

      <EqGraph
        width={graphW}
        height={Math.max(240, Math.min(460, height - 540))}
        gains={gains}
        on={on}
        native={native}
        playing={isPlaying}
        bpm={track.bpm}
        beatOffset={track.beatOffset}
        onLive={onLive}
        values={eq.on ? eq.gains : eq.gains.map(() => 0)}
        activeIndex={active}
      />


      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={{ flexGrow: 0 }}>
        {EQ_PRESETS.map((p) => {
          const sel = eq.preset === p.id;
          return (
            <Pressable
              key={p.id}
              accessibilityRole="radio"
              accessibilityState={{ selected: sel }}
              accessibilityHint={p.note}
              onPress={() => pick(p.id)}
              style={[styles.chip, sel && styles.chipOn]}
            >
              <PresetGlyph gains={p.gains} color={sel ? studio.onPrimary : studio.textSecondary} />
              <Text style={[type.tab, { fontSize: 14, color: sel ? studio.onPrimary : studio.textPrimary }]}>{p.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={styles.option}>
        <View style={{ flex: 1 }}>
          <Text style={type.bodyStrong}>Авто-громкость</Text>
          <Text style={type.caption}>Подъём полос не делает трек громче и не перегружает звук</Text>
        </View>
        <Switch
          accessibilityLabel="Авто-громкость"
          value={eq.autoGain}
          onValueChange={(v) => commit({ ...eq, autoGain: v })}
          trackColor={{ true: studio.textPrimary, false: '#2A2A2A' }}
          thumbColor={studio.textStrong}
        />
      </View>

      <Text style={[type.caption, styles.note]}>
        {native
          ? 'Тяни точку вверх или вниз, веди пальцем вбок к соседней полосе. Двойной тап сбрасывает полосу. Настройка попадает в сохранённый файл.'
          : 'В Expo Go звук эквалайзера слышно только в сохранённом файле. В установленном приложении он работает вживую.'}
      </Text>

      <View style={{ flex: 1 }} />

      <View style={styles.bottom}>
        <Pressable accessibilityRole="button" accessibilityLabel="Сбросить" onPress={reset} style={styles.ghost}>
          <RotateCcw size={16} color={studio.textPrimary} />
          <Text style={[type.button, { color: studio.textPrimary }]}>Сбросить</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Сравнить: держи, чтобы послушать без эквалайзера"
          onPressIn={() => compare(true)}
          onPressOut={() => compare(false)}
          style={[styles.ghost, comparing && { backgroundColor: studio.textPrimary }]}
        >
          <Text style={[type.button, { color: comparing ? studio.onPrimary : studio.textPrimary }]}>Сравнить</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Готово" onPress={() => router.back()} style={styles.done}>
          <Text style={[type.button, { color: studio.onPrimary }]}>Готово</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

/** Ten values under the graph, each under its knob, the dragged one lit. */
function BandValues({ values, active, x, width }: { values: number[]; active: number; x: number[]; width: number }) {
  return (
    <View style={{ width, height: 18 }}>
      {values.map((g, i) => (
        <Text
          key={EQ_FREQS[i]}
          style={[
            type.num,
            styles.value,
            { left: x[i] - 20, color: i === active ? studio.red : Math.abs(g) >= 0.25 ? studio.textPrimary : studio.textMuted },
          ]}
        >
          {Math.abs(g) < 0.05 ? '0' : fmtDb(g)}
        </Text>
      ))}
    </View>
  );
}

/** Tiny curve on each preset chip, so the shape is visible before tapping. */
function PresetGlyph({ gains, color }: { gains: number[]; color: string }) {
  const d = useMemo(() => {
    const c = eqCurve(gains, 24);
    return c.map((db, i) => `${i ? 'L' : 'M'}${((i / 23) * 26).toFixed(1)} ${(8 - (db / SCALE) * 7).toFixed(1)}`).join(' ');
  }, [gains]);
  return (
    <Svg width={26} height={16}>
      <Path d={d} stroke={color} strokeWidth={1.6} fill="none" strokeLinecap="round" />
    </Svg>
  );
}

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
  values: number[];
  activeIndex: number;
};

function EqGraph({ width: W, height: H, gains, on, native, playing, bpm, beatOffset, onLive, values, activeIndex }: GraphProps) {
  const mid = H / 2;
  const half = H / 2 - 10;
  const bandX = useMemo(() => EQ_FREQS.map((f) => freqToX(f) * W), [W]);
  const activeBand = useSharedValue(-1);
  const startGain = useSharedValue(0);
  const startY = useSharedValue(0);
  const spectrum = useSharedValue<number[]>(Array.from({ length: BARS }, () => 0));
  const pulse = useBeatPulse(bpm, beatOffset, playing);

  // Live spectrum: the engine's analyser read ~30×/s on the JS thread, drawn on the UI thread.
  useEffect(() => {
    if (!native) return;
    const binsPerBar: [number, number][] = [];
    let timer: ReturnType<typeof setInterval> | null = null;
    const tick = () => {
      const data = readSpectrum();
      if (!data) {
        if (spectrum.value[0] !== 0 || spectrum.value[BARS >> 1] !== 0) spectrum.value = Array.from({ length: BARS }, () => 0);
        return;
      }
      if (!binsPerBar.length) {
        const hzPerBin = 24000 / data.length;
        for (let b = 0; b < BARS; b++) {
          const lo = Math.max(1, Math.floor((20 * 1000 ** (b / BARS)) / hzPerBin));
          const hi = Math.max(lo + 1, Math.floor((20 * 1000 ** ((b + 1) / BARS)) / hzPerBin));
          binsPerBar.push([lo, Math.min(hi, data.length)]);
        }
      }
      const out: number[] = [];
      for (let b = 0; b < BARS; b++) {
        const [lo, hi] = binsPerBar[b];
        let m = 0;
        for (let i = lo; i < hi; i++) m = Math.max(m, data[i]);
        out.push(m / 255);
      }
      spectrum.value = out;
    };
    timer = setInterval(tick, 33);
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [native, spectrum]);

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
    strokeOpacity: (on.value ? 0.22 : 0.06) + (on.value ? 0.45 : 0) * pulse.value,
  }));
  const specProps = useAnimatedProps(() => {
    const s = spectrum.value;
    const bw = W / BARS;
    let d = '';
    for (let b = 0; b < BARS; b++) {
      const h = Math.max(0, s[b]) * (H - 18);
      if (h < 1) continue;
      const x = b * bw + 1;
      d += `M${x.toFixed(1)} ${(H - h).toFixed(1)} h${(bw - 2).toFixed(1)} V${H} h${(-(bw - 2)).toFixed(1)} Z `;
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
  const pan = Gesture.Pan()
    .minDistance(0)
    .onBegin((e) => {
      const b = nearest(e.x);
      activeBand.value = b;
      startGain.value = gains.value[b];
      startY.value = e.y;
    })
    .onUpdate((e) => {
      // Sliding sideways hands the finger to the next band, which then moves from where it is.
      const b = nearest(e.x);
      if (b !== activeBand.value) {
        activeBand.value = b;
        startGain.value = gains.value[b];
        startY.value = e.y;
      }
      const g = Math.round(Math.max(-EQ_RANGE, Math.min(EQ_RANGE, startGain.value - ((e.y - startY.value) / half) * SCALE)) * 2) / 2;
      if (g !== gains.value[b]) {
        const next = gains.value.slice();
        next[b] = g;
        gains.value = next;
        if (!on.value) on.value = 1;
        report(b, false);
      }
    })
    .onFinalize(() => {
      if (activeBand.value >= 0) report(activeBand.value, true);
      activeBand.value = -1;
    });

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
    <View style={{ marginHorizontal: GUTTER, marginTop: spacing[3] }}>
      <GestureDetector gesture={gesture}>
        <View
          accessible
          accessibilityLabel="График эквалайзера"
          accessibilityHint="Проведи пальцем вверх или вниз, чтобы поднять или опустить полосу"
          style={[styles.graph, { width: W, height: H }]}
        >
          <Svg width={W} height={H}>
            <Defs>
              <LinearGradient id="eqFill" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={studio.red} stopOpacity={0.38} />
                <Stop offset="0.5" stopColor={studio.red} stopOpacity={0.04} />
                <Stop offset="1" stopColor={studio.red} stopOpacity={0.38} />
              </LinearGradient>
              <LinearGradient id="eqSpec" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={studio.textPrimary} stopOpacity={0.22} />
                <Stop offset="1" stopColor={studio.textPrimary} stopOpacity={0.04} />
              </LinearGradient>
            </Defs>
            {ZONES.slice(1).map((z) => (
              <Line key={z.label} x1={freqToX(z.from) * W} x2={freqToX(z.from) * W} y1={20} y2={H} stroke={studio.textPrimary} strokeOpacity={0.05} />
            ))}
            {GRID_HZ.map(([hz]) => (
              <Line key={hz} x1={freqToX(hz) * W} x2={freqToX(hz) * W} y1={H - 4} y2={H} stroke={studio.textPrimary} strokeOpacity={0.25} />
            ))}
            {GRID_DB.map((db) => (
              <Line
                key={db}
                x1={0}
                x2={W}
                y1={mid - (db / SCALE) * half}
                y2={mid - (db / SCALE) * half}
                stroke={studio.textPrimary}
                strokeOpacity={db === 0 ? 0.22 : 0.07}
                strokeDasharray={db === 0 ? undefined : '2 5'}
              />
            ))}
            <AnimatedPath animatedProps={specProps} fill="url(#eqSpec)" />
            <AnimatedPath animatedProps={fillProps} fill="url(#eqFill)" />
            <AnimatedPath animatedProps={glowProps} stroke={studio.red} strokeWidth={9} fill="none" strokeLinecap="round" strokeLinejoin="round" />
            <AnimatedPath animatedProps={lineProps} stroke={studio.textStrong} strokeWidth={2.2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
          {/* Labels as RN Text (system face, like the rest of the app): SVG text fell back to a serif. */}
          {ZONES.map((z) => {
            const x1 = freqToX(z.from) * W;
            const x2 = freqToX(z.to) * W;
            return (
              <Text
                key={z.label}
                pointerEvents="none"
                style={[type.caption, styles.zone, { left: (x1 + x2) / 2 - 30, color: z.color }]}
              >
                {z.label}
              </Text>
            );
          })}
          {GRID_DB.filter((db) => db !== 0).map((db) => (
            <Text
              key={`t${db}`}
              pointerEvents="none"
              style={[type.caption, styles.dbMark, { top: mid - (db / SCALE) * half - 14 }]}
            >
              {db > 0 ? `+${db}` : `${db}`}
            </Text>
          ))}
          {EQ_FREQS.map((f, i) => (
            <Knob key={f} i={i} x={bandX[i]} gains={gains} level={atBands} on={on} active={activeBand} yOf={yOf} />
          ))}
        </View>
      </GestureDetector>
      <View style={[styles.hzRow, { width: W }]}>
        {EQ_FREQS.map((hz, i) => (
          <Text key={hz} style={[type.caption, styles.hz, { left: bandX[i] - 16 }]}>
            {EQ_LABELS[i]}
          </Text>
        ))}
      </View>
      <BandValues values={values} active={activeIndex} x={bandX} width={W} />
    </View>
  );
}

const KNOB = 18;

function Knob({
  i,
  x,
  gains,
  level,
  on,
  active,
  yOf,
}: {
  i: number;
  x: number;
  gains: SharedValue<number[]>;
  level: SharedValue<number[]>;
  on: SharedValue<number>;
  active: SharedValue<number>;
  yOf: (db: number) => number;
}) {
  const style = useAnimatedStyle(() => {
    const sel = active.value === i;
    const g = on.value ? gains.value[i] : 0;
    const y = yOf(Math.max(-SCALE + 0.6, Math.min(SCALE - 0.6, level.value[i] ?? 0)));
    return {
      transform: [{ translateX: x - KNOB / 2 }, { translateY: y - KNOB / 2 }, { scale: sel ? 1.35 : 1 }],
      backgroundColor: sel ? studio.red : Math.abs(g) >= 0.25 ? studio.textStrong : '#1C1C1C',
      borderColor: sel ? studio.textStrong : Math.abs(g) >= 0.25 ? studio.textStrong : '#EDEBE680',
    };
  });
  return <Animated.View pointerEvents="none" style={[styles.knob, style]} />;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: studio.backgroundBody },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingHorizontal: GUTTER, paddingVertical: spacing[2] },
  round: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: studio.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trackRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingHorizontal: GUTTER, marginTop: spacing[2] },
  play: { width: 44, height: 44, borderRadius: 22, backgroundColor: studio.primary, alignItems: 'center', justifyContent: 'center' },
  graph: {
    borderRadius: 20,
    backgroundColor: studio.panel,
    borderWidth: 1,
    borderColor: studio.hairline,
    overflow: 'hidden',
  },
  knob: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    borderWidth: 2,
    shadowColor: '#000',
    shadowOpacity: 0.6,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  zone: { position: 'absolute', top: 4, width: 60, textAlign: 'center', fontSize: 10, opacity: 0.85 },
  dbMark: { position: 'absolute', right: 6, fontSize: 9, color: studio.textMuted, fontVariant: ['tabular-nums'] },
  hzRow: { height: 16, marginTop: 6 },
  hz: { position: 'absolute', width: 32, textAlign: 'center', fontSize: 10, color: studio.textMuted },
  value: { position: 'absolute', width: 40, textAlign: 'center', fontSize: 11 },
  chips: { gap: spacing[2], paddingHorizontal: GUTTER, paddingVertical: spacing[4] },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: studio.panelRaised,
    borderWidth: 1,
    borderColor: studio.hairline,
  },
  chipOn: { backgroundColor: studio.primary, borderColor: studio.primary },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingHorizontal: GUTTER },
  note: { paddingHorizontal: GUTTER, marginTop: spacing[3] },
  bottom: { flexDirection: 'row', gap: spacing[2], paddingHorizontal: GUTTER, paddingTop: spacing[3], paddingBottom: spacing[2] },
  ghost: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: studio.outline,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  done: { flex: 1, height: 48, borderRadius: 24, backgroundColor: studio.primary, alignItems: 'center', justifyContent: 'center' },
});

