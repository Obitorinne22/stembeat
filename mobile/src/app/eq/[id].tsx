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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { LinearGradient as ExpoGradient } from 'expo-linear-gradient';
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
import { dock, font, GUTTER, spacing, studio } from '@/theme';

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** Points on the drawn curve, log-spaced 20 Hz..20 kHz. */
const POINTS = 96;
/** Spectrum bars. */
const BARS = 48;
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
  const insets = useSafeAreaInsets();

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
  const big =
    active >= 0
      ? `${fmtDb(eq.gains[active])} дБ`
      : comparing || !eq.on
        ? 'Без эквалайзера'
        : (preset?.label ?? 'Свой звук');
  const small =
    active >= 0
      ? `${EQ_LABELS[active]} Гц`
      : comparing
        ? 'отпусти, чтобы вернуть'
        : !eq.on
          ? 'включи, чтобы слышать настройку'
          : (preset?.note ?? 'твоя кривая');

  return (
    <View style={styles.root}>
      <Backdrop uri={coverUri(track)} />

      <View style={[styles.top, { paddingTop: topInset + spacing[1] }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Закрыть" hitSlop={12} onPress={() => router.back()} style={styles.round}>
          <ChevronDown size={22} color={studio.textPrimary} />
        </Pressable>
        <Text style={styles.title}>Эквалайзер</Text>
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel="Эквалайзер"
          accessibilityState={{ checked: eq.on }}
          onPress={() => setOn(!eq.on)}
          style={[styles.toggle, eq.on && styles.toggleOn]}
        >
          <Text style={[styles.toggleText, eq.on && { color: studio.onPrimary }]}>{eq.on ? 'Вкл' : 'Выкл'}</Text>
        </Pressable>
      </View>

      <View style={styles.trackRow}>
        <View style={styles.trackPill}>
          <CoverDisc uri={coverUri(track)} seed={track.id} size={30} />
          <Text numberOfLines={1} style={styles.trackTitle}>
            {track.title}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isPlaying ? 'Пауза' : 'Играть'}
          disabled={!loaded}
          onPress={toggle}
          style={[styles.round, { width: 46, height: 46, borderRadius: 23 }, !loaded && { opacity: 0.4 }]}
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

      {/* White panel at the bottom, like the dock on the home screen. */}
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing[4]) }]}>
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
                <PresetGlyph gains={p.gains} color={sel ? dock.card : dock.iconMuted} />
                <Text style={[styles.chipText, sel && { color: dock.card }]}>{p.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.option}>
          <View style={{ flex: 1 }}>
            <Text style={styles.optionTitle}>Авто-громкость</Text>
            <Text style={styles.optionSub}>
              {native ? 'Подъём полос не перегружает звук' : 'В Expo Go эквалайзер слышно в сохранённом файле'}
            </Text>
          </View>
          <Switch
            accessibilityLabel="Авто-громкость"
            value={eq.autoGain}
            onValueChange={(v) => commit({ ...eq, autoGain: v })}
            trackColor={{ true: dock.ink, false: dock.highlight }}
            thumbColor={dock.card}
            ios_backgroundColor={dock.highlight}
          />
        </View>

        <View style={styles.bottom}>
          <Pressable accessibilityRole="button" accessibilityLabel="Сбросить" onPress={reset} style={styles.soft}>
            <RotateCcw size={16} color={dock.textPrimary} />
            <Text style={styles.softText}>Сбросить</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Сравнить: держи, чтобы послушать без эквалайзера"
            onPressIn={() => compare(true)}
            onPressOut={() => compare(false)}
            style={[styles.soft, comparing && { backgroundColor: dock.ink }]}
          >
            <Text style={[styles.softText, comparing && { color: dock.card }]}>{comparing ? 'Без EQ' : 'Сравнить'}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Готово" onPress={() => router.back()} style={styles.done}>
            <Text style={[styles.softText, { color: dock.card }]}>Готово</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

/** The screen takes the cover's colour like the home screen: the cover blurred under a dark veil,
 * or plain graphite for a track without one. */
function Backdrop({ uri }: { uri: string | null }) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {uri ? (
        <Image source={{ uri }} blurRadius={60} contentFit="cover" style={[StyleSheet.absoluteFill, { opacity: 0.75 }]} />
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: studio.panelRaised }]} />
      )}
      <ExpoGradient
        colors={['rgba(10,10,10,0.35)', 'rgba(10,10,10,0.6)', 'rgba(10,10,10,0.94)']}
        locations={[0, 0.45, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

/** Tiny curve on each preset chip, so the shape is visible before tapping. */
function PresetGlyph({ gains, color }: { gains: number[]; color: string }) {
  const d = useMemo(() => {
    const c = eqCurve(gains, 24);
    return c.map((db, i) => `${i ? 'L' : 'M'}${((i / 23) * 22 + 1).toFixed(1)} ${(8 - (db / SCALE) * 7).toFixed(1)}`).join(' ');
  }, [gains]);
  return (
    <Svg width={24} height={16}>
      <Path d={d} stroke={color} strokeWidth={1.8} fill="none" strokeLinecap="round" />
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
};

function EqGraph({ width: W, height: H, gains, on, native, playing, bpm, beatOffset, onLive }: GraphProps) {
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
    strokeOpacity: (on.value ? 0.06 : 0.02) + (on.value ? 0.2 : 0) * pulse.value,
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
    <View style={{ marginHorizontal: GUTTER, marginTop: spacing[2] }}>
      <GestureDetector gesture={gesture}>
        <View
          accessible
          accessibilityLabel="График эквалайзера"
          accessibilityHint="Проведи пальцем вверх или вниз, чтобы поднять или опустить полосу"
          style={{ width: W, height: H }}
        >
          <Svg width={W} height={H}>
            <Defs>
              <LinearGradient id="eqFill" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={studio.textStrong} stopOpacity={0.2} />
                <Stop offset="0.5" stopColor={studio.textStrong} stopOpacity={0.02} />
                <Stop offset="1" stopColor={studio.textStrong} stopOpacity={0.2} />
              </LinearGradient>
              <LinearGradient id="eqSpec" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={studio.textPrimary} stopOpacity={0.14} />
                <Stop offset="1" stopColor={studio.textPrimary} stopOpacity={0.02} />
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
            <AnimatedPath animatedProps={specProps} fill="url(#eqSpec)" />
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
            <Knob key={f} i={i} x={bandX[i]} gains={gains} level={atBands} on={on} active={activeBand} yOf={yOf} />
          ))}
        </View>
      </GestureDetector>
      <View style={[styles.hzRow, { width: W }]}>
        {EQ_FREQS.map((hz, i) => (
          <Text key={hz} style={[styles.hz, { left: bandX[i] - 16 }]}>
            {EQ_LABELS[i]}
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
    // Paper dots on the line; a flat band is a ring, the dragged one grows a soft halo.
    const moved = Math.abs(g) >= 0.25;
    return {
      transform: [{ translateX: x - KNOB / 2 }, { translateY: y - KNOB / 2 }, { scale: sel ? 1.5 : 1 }],
      backgroundColor: moved || sel ? studio.textStrong : studio.backgroundBody,
      borderColor: sel ? studio.outline : studio.textStrong,
      borderWidth: sel ? 4 : 2,
    };
  });
  return <Animated.View pointerEvents="none" style={[styles.knob, style]} />;
}

const ROUND_BG = 'rgba(237,235,230,0.12)';

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: studio.backgroundBody },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingHorizontal: GUTTER, paddingBottom: spacing[2] },
  title: { ...font.heavy, flex: 1, textAlign: 'center', fontSize: 20, letterSpacing: -0.4, color: studio.textStrong },
  round: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: ROUND_BG,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: studio.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggle: {
    minWidth: 64,
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    backgroundColor: ROUND_BG,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: studio.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleOn: { backgroundColor: studio.primary, borderColor: studio.primary },
  toggleText: { ...font.semibold, fontSize: 14, color: studio.textPrimary },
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
    backgroundColor: ROUND_BG,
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
  sheet: {
    marginTop: spacing[4],
    paddingTop: spacing[4],
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: dock.background,
    gap: spacing[4],
  },
  chips: { gap: spacing[2], paddingHorizontal: GUTTER },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: dock.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: dock.hairline,
  },
  chipOn: { backgroundColor: dock.ink, borderColor: dock.ink },
  chipText: { ...font.semibold, fontSize: 15, color: dock.textPrimary },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingHorizontal: GUTTER },
  optionTitle: { ...font.semibold, fontSize: 16, color: dock.textPrimary },
  optionSub: { ...font.regular, fontSize: 13, color: dock.textSecondary, marginTop: 1 },
  bottom: { flexDirection: 'row', gap: spacing[2], paddingHorizontal: GUTTER },
  soft: {
    flex: 1,
    height: 50,
    borderRadius: 25,
    backgroundColor: dock.highlight,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  softText: { ...font.semibold, fontSize: 16, color: dock.textPrimary },
  done: { flex: 1, height: 50, borderRadius: 25, backgroundColor: dock.ink, alignItems: 'center', justifyContent: 'center' },
});
