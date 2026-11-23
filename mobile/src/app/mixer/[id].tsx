// «Пульт»: the hardware-style console, full screen. Opens from the track toolbar (or a swipe up on the stems);
// no swipe-to-close, so vertical fader drags never dismiss it.
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronDown, Pause, Play } from 'lucide-react-native';
import { useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Knob } from '@/components/Knob';
import { IconButton, PillButton } from '@/components/ui';
import { SaveButton } from '@/components/SaveButton';
import { useDragToClose } from '@/components/useDragToClose';
import { useTopInset } from '@/components/useTopInset';
import { CAP, MARKS, VerticalFader } from '@/components/VerticalFader';
import { Vinyl } from '@/components/Vinyl';
import { liveVolume, toggle, usePlayer } from '@/lib/player';
import { presetById } from '@/lib/presets';
import { effectiveMix, stripsOf, toolsOf, useStore } from '@/lib/store';
import { volumeDb } from '@/lib/tools';
import { spacing, stem, STEM_ORDER, studio, type, type StemId } from '@/theme';

const SHORT: Record<StemId, string> = { vocals: 'Вокал', drums: 'Ударн.', bass: 'Бас', other: 'Другое' };

function clock(sec: number) {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
}

/** The big clock, on its own subscription so the faders are not re-rendered 4×/s. */
function Clock({ live }: { live: boolean }) {
  const position = usePlayer((p) => p.position);
  return <Text style={styles.clock}>{clock(live ? position : 0)}</Text>;
}

export default function Mixer() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const track = useStore((s) => s.tracks.find((t) => t.id === id));
  const setStemVolume = useStore((s) => s.setStemVolume);
  const toggleMute = useStore((s) => s.toggleMute);
  const toggleSolo = useStore((s) => s.toggleSolo);
  const setStrip = useStore((s) => s.setStrip);
  const resetConsole = useStore((s) => s.resetConsole);
  const playing = usePlayer((p) => p.playing);
  const duration = usePlayer((p) => p.duration);
  const trackId = usePlayer((p) => p.trackId);
  const rendering = usePlayer((p) => p.rendering);
  const fxFailed = usePlayer((p) => p.fxFailed);
  // The faders take whatever height is left, so the whole console fits on screen without scrolling.
  const [fader, setFader] = useState({ y: 0, h: 0 });
  const topInset = useTopInset();
  const drag = useDragToClose(() => router.back(), 120);

  if (!track) return null;
  const loaded = trackId === track.id;
  const isPlaying = loaded && playing;
  const mix = effectiveMix(track);
  const strips = stripsOf(track);
  const tempo = toolsOf(track).tempo;

  return (
    <Animated.View style={[{ flex: 1, backgroundColor: studio.backgroundBody }, drag.style]}>
      <SafeAreaView edges={['bottom', 'left', 'right']} style={{ flex: 1, paddingHorizontal: spacing[4], paddingTop: topInset }}>
        {/* Pull down here (handle, title row) to close; the faders below never close the screen. */}
        <View {...drag.handlers}>
          <View style={styles.grab} />
          <View style={styles.top}>
            <IconButton label="Свернуть пульт" onPress={() => router.back()}>
              <ChevronDown size={18} color={studio.textPrimary} />
            </IconButton>
            <Text style={[type.tab, { fontSize: 20, letterSpacing: 2, color: studio.textPrimary }]}>Пульт</Text>
            <SaveButton track={track} />
          </View>
          <Text style={[type.caption, { fontSize: 11, textAlign: 'center', marginTop: 6, color: studio.textMuted }]}>
            {rendering
              ? 'ВЫС, НИЗ и ПАН готовит сервер, несколько секунд…'
              : fxFailed
                ? 'Сервер не успел приготовить звук, покрути ручку ещё раз'
                : 'Потяни за верх, чтобы закрыть'}
          </Text>
        </View>

        <View style={[styles.panel, styles.transport]}>
          <Vinyl size={40} mix={mix} glow={false} playing={isPlaying} />
          <IconButton label={isPlaying ? 'Пауза' : 'Играть'} filled diameter={40} onPress={toggle}>
            {isPlaying ? (
              <Pause size={14} color={studio.onPrimary} fill={studio.onPrimary} />
            ) : (
              <Play size={14} color={studio.onPrimary} fill={studio.onPrimary} />
            )}
          </IconButton>
          <View style={{ flex: 1 }}>
            <Clock live={loaded} />
            <Text style={[type.mono, { fontSize: 10 }]}>
              ИЗ {clock(track.duration ?? duration).slice(0, 5)} ·{' '}
              {(track.preset ? presetById(track.preset).label : 'свой микс').toUpperCase()}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 2 }}>
            <Text style={[type.mono, { fontSize: 14, color: studio.textPrimary }]}>
              {track.bpm ? `${(track.bpm * tempo).toFixed(1)} BPM` : '—'}
            </Text>
            <Text style={[type.mono, { fontSize: 11 }]}>{track.key ?? ''}</Text>
          </View>
        </View>

        <View style={[styles.panel, styles.console]}>
          <View style={styles.scale}>
            {fader.h > 0 &&
              MARKS.map(([m, p]) => (
                <Text key={m} style={[styles.scaleText, { top: fader.y + CAP / 2 + p * (fader.h - CAP) - 5 }]}>
                  {m}
                </Text>
              ))}
          </View>
          {STEM_ORDER.map((s, i) => {
            const muted = track.muted.includes(s);
            const soloed = track.solo.includes(s);
            const active = mix[s] > 0;
            const st = strips[s];
            return (
              <View key={s} style={[styles.strip, i > 0 && styles.stripBorder]}>
                <Knob
                  size={24}
                  label="ВЫС"
                  bipolar
                  color={stem[s]}
                  value={st.high}
                  onChange={(v) => setStrip(track.id, s, { high: v })}
                />
                <Knob
                  size={24}
                  label="НИЗ"
                  bipolar
                  color={stem[s]}
                  value={st.low}
                  onChange={(v) => setStrip(track.id, s, { low: v })}
                />
                <Knob size={24} label="ПАН" bipolar value={st.pan} onChange={(v) => setStrip(track.id, s, { pan: v })} />
                <View style={{ flexDirection: 'row', gap: 4, marginTop: 2 }}>
                  <MS
                    text="M"
                    on={muted}
                    color={studio.primary}
                    label={`Выключить: ${SHORT[s]}`}
                    onPress={() => toggleMute(track.id, s)}
                  />
                  <MS text="S" on={soloed} color={stem[s]} label={`Соло: ${SHORT[s]}`} onPress={() => toggleSolo(track.id, s)} />
                </View>
                <View
                  style={{ flex: 1, alignSelf: 'stretch', alignItems: 'center' }}
                  onLayout={
                    i === 0
                      ? (e) => {
                          const { y, height } = e.nativeEvent.layout;
                          if (Math.abs(height - fader.h) > 1 || Math.abs(y - fader.y) > 1) setFader({ y, h: height });
                        }
                      : undefined
                  }
                >
                  {fader.h > 0 && (
                    <VerticalFader
                      label={`Громкость: ${SHORT[s]}`}
                      value={track.mix[s]}
                      color={stem[s]}
                      height={fader.h}
                      level={isPlaying && active ? 0.55 + 0.3 * mix[s] : 0}
                      disabled={!active}
                      onChange={(v) => setStemVolume(track.id, s, v)}
                  onLive={(v) => liveVolume(track.id, s, v)}
                    />
                  )}
                </View>
                <Text
                  style={[
                    styles.plate,
                    { borderTopColor: active ? stem[s] : '#3A3A44', color: active ? studio.textPrimary : studio.textMuted },
                  ]}
                >
                  {SHORT[s]}
                </Text>
                <Text style={[type.mono, { fontSize: 9 }]}>{muted ? 'MUTE' : `${volumeDb(track.mix[s])} dB`}</Text>
              </View>
            );
          })}
        </View>

        <View style={styles.actions}>
          <PillButton label="Сбросить" variant="outline" onPress={() => resetConsole(track.id)} style={{ flex: 1 }} />
          <PillButton label="Готово" onPress={() => router.back()} style={{ flex: 1 }} />
        </View>
      </SafeAreaView>
    </Animated.View>
  );
}

function MS({
  text,
  on,
  color,
  label,
  onPress,
}: {
  text: string;
  on: boolean;
  color: string;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={8}
      style={{
        width: 28,
        height: 24,
        borderRadius: 5,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: on ? color : '#FFFFFF26',
        backgroundColor: on ? color : '#141418',
      }}
    >
      <Text style={[type.mono, { fontSize: 10, color: on ? studio.onPrimary : studio.textSecondary }]}>{text}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  grab: {
    alignSelf: 'center',
    width: 40,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#FFFFFF40',
    marginTop: 4,
    marginBottom: 2,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing[2],
    paddingHorizontal: spacing[2],
  },
  panel: { backgroundColor: '#0B0B0E', borderWidth: 1, borderColor: '#FFFFFF14', borderRadius: 16 },
  transport: { marginTop: 10, paddingVertical: 10, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  clock: { fontFamily: 'Manrope_700Bold', fontSize: 24, fontVariant: ['tabular-nums'], color: studio.textPrimary },
  console: { flex: 1, marginTop: 12, marginBottom: 12, flexDirection: 'row', overflow: 'hidden', borderRadius: 18 },
  scale: { width: 22, borderRightWidth: 1, borderRightColor: '#FFFFFF0F' },
  scaleText: { position: 'absolute', right: 3, fontFamily: 'Manrope_600SemiBold', fontSize: 8, color: studio.textMuted },
  strip: { flex: 1, minWidth: 0, alignItems: 'center', gap: 6, paddingTop: 12, paddingBottom: 10 },
  stripBorder: { borderLeftWidth: 1, borderLeftColor: '#FFFFFF0F' },
  plate: {
    fontFamily: 'Oswald_500Medium',
    fontSize: 11,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    paddingVertical: 3,
    width: 58,
    textAlign: 'center',
    borderRadius: 4,
    backgroundColor: '#16161B',
    borderTopWidth: 2,
    overflow: 'hidden',
  },
  actions: { flexDirection: 'row', gap: spacing[2], paddingHorizontal: spacing[2], paddingBottom: spacing[4] },
});
