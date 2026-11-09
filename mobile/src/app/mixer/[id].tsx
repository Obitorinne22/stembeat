// «Пульт»: the hardware-style console. Opens by swiping up on the track's stems, closes by swiping down.
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronDown, Pause, Play } from 'lucide-react-native';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Knob } from '@/components/Knob';
import { IconButton, PillButton } from '@/components/ui';
import { FADER_H, MARKS, VerticalFader } from '@/components/VerticalFader';
import { Vinyl } from '@/components/Vinyl';
import { toggle, usePlayer } from '@/lib/player';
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

export default function Mixer() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const track = useStore((s) => s.tracks.find((t) => t.id === id));
  const setStemVolume = useStore((s) => s.setStemVolume);
  const toggleMute = useStore((s) => s.toggleMute);
  const toggleSolo = useStore((s) => s.toggleSolo);
  const setStrip = useStore((s) => s.setStrip);
  const resetConsole = useStore((s) => s.resetConsole);
  const { playing, position, duration, trackId } = usePlayer();

  if (!track) return null;
  const loaded = trackId === track.id;
  const isPlaying = loaded && playing;
  const mix = effectiveMix(track);
  const strips = stripsOf(track);
  const tempo = toolsOf(track).tempo;

  return (
    <SafeAreaView style={{ flex: 1, paddingHorizontal: spacing[4] }}>
      <View style={styles.top}>
        <IconButton label="Свернуть пульт" onPress={() => router.back()}>
          <ChevronDown size={18} color={studio.textPrimary} />
        </IconButton>
        <Text style={[type.tab, { fontSize: 20, letterSpacing: 2, color: studio.textPrimary }]}>Пульт</Text>
        <PillButton label="Сохранить" onPress={() => Alert.alert('Экспорт', 'Сохранение в MP3 и WAV появится в следующей сборке.')} />
      </View>
      <Text style={[type.caption, { fontSize: 11, textAlign: 'center', marginTop: 6, color: studio.textMuted }]}>
        Смахни вниз, чтобы вернуться к пластинке
      </Text>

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
          <Text style={styles.clock}>{clock(loaded ? position : 0)}</Text>
          <Text style={[type.mono, { fontSize: 10 }]}>
            ИЗ {clock(track.duration ?? duration).slice(0, 5)} · {(track.preset ? presetById(track.preset).label : 'свой микс').toUpperCase()}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 2 }}>
          <Text style={[type.mono, { fontSize: 14, color: studio.textPrimary }]}>
            {track.bpm ? `${(track.bpm * tempo).toFixed(1)} BPM` : '—'}
          </Text>
          <Text style={[type.mono, { fontSize: 11 }]}>{track.key ?? ''}</Text>
        </View>
      </View>

      <ScrollView horizontal={false} contentContainerStyle={{ paddingBottom: spacing[4] }}>
        <View style={[styles.panel, styles.console]}>
          <View style={styles.scale}>
            {MARKS.map(([m, p]) => (
              <Text key={m} style={[styles.scaleText, { top: 200 + 17 + p * (FADER_H - 34) - 5 }]}>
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
                <Knob size={24} label="ВЫС" bipolar color={stem[s]} value={st.high} onChange={(v) => setStrip(track.id, s, { high: v })} />
                <Knob size={24} label="НИЗ" bipolar color={stem[s]} value={st.low} onChange={(v) => setStrip(track.id, s, { low: v })} />
                <Knob size={24} label="ПАН" bipolar value={st.pan} onChange={(v) => setStrip(track.id, s, { pan: v })} />
                <View style={{ flexDirection: 'row', gap: 4, marginTop: 2 }}>
                  <MS text="M" on={muted} color={studio.primary} label={`Выключить: ${SHORT[s]}`} onPress={() => toggleMute(track.id, s)} />
                  <MS text="S" on={soloed} color={stem[s]} label={`Соло: ${SHORT[s]}`} onPress={() => toggleSolo(track.id, s)} />
                </View>
                <VerticalFader
                  label={`Громкость: ${SHORT[s]}`}
                  value={track.mix[s]}
                  color={stem[s]}
                  level={isPlaying && active ? 0.55 + 0.3 * mix[s] : 0}
                  disabled={!active}
                  onChange={(v) => setStemVolume(track.id, s, v)}
                />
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
      </ScrollView>

      <View style={styles.actions}>
        <PillButton label="Сбросить" variant="outline" onPress={() => resetConsole(track.id)} style={{ flex: 1 }} />
        <PillButton label="Готово" onPress={() => router.back()} style={{ flex: 1 }} />
      </View>
    </SafeAreaView>
  );
}

function MS({ text, on, color, label, onPress }: { text: string; on: boolean; color: string; label: string; onPress: () => void }) {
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
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: spacing[2], paddingHorizontal: spacing[2] },
  panel: { backgroundColor: '#0B0B0E', borderWidth: 1, borderColor: '#FFFFFF14', borderRadius: 16 },
  transport: { marginTop: 10, paddingVertical: 10, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  clock: { fontFamily: 'JetBrainsMono_600SemiBold', fontSize: 22, letterSpacing: 1, color: studio.textPrimary },
  console: { marginTop: 12, flexDirection: 'row', overflow: 'hidden', borderRadius: 18 },
  scale: { width: 22, borderRightWidth: 1, borderRightColor: '#FFFFFF0F' },
  scaleText: { position: 'absolute', right: 3, fontFamily: 'JetBrainsMono_400Regular', fontSize: 8, color: studio.textMuted },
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
