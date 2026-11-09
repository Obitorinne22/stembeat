// One track screen: record, presets, transport, stems (volume, mute, solo) and tools.
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronDown, Pause, Play } from 'lucide-react-native';
import { useEffect } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Fader } from '@/components/Fader';
import { IconButton, PillButton, Segmented, SectionLabel } from '@/components/ui';
import { Vinyl } from '@/components/Vinyl';
import { Waveform } from '@/components/Waveform';
import { DEMO_MODE } from '@/lib/jobs';
import { formatTime, load, seek, toggle, usePlayer } from '@/lib/player';
import { PRESETS } from '@/lib/presets';
import { effectiveMix, useStore } from '@/lib/store';
import { GUTTER, spacing, stem, STEM_LABEL, STEM_ORDER, studio, type } from '@/theme';

const TOOLS = [
  { id: 'tempo', glyph: '1×', cap: 'Темп' },
  { id: 'key', glyph: '0', cap: 'Тон' },
  { id: 'loop', glyph: 'A–B', cap: 'Луп' },
  { id: 'metro', glyph: '♩', cap: 'Метроном' },
  { id: 'fx', glyph: 'FX', cap: 'Эффекты' },
] as const;

export default function TrackScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const track = useStore((s) => s.tracks.find((t) => t.id === id));
  const setPreset = useStore((s) => s.setPreset);
  const setStemVolume = useStore((s) => s.setStemVolume);
  const toggleMute = useStore((s) => s.toggleMute);
  const toggleSolo = useStore((s) => s.toggleSolo);
  const { playing, position, duration, trackId } = usePlayer();

  useEffect(() => {
    if (track?.status === 'done') load(track);
  }, [track?.id, track?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!track) {
    return (
      <SafeAreaView style={styles.center}>
        <Text style={type.title}>Трек не найден</Text>
        <PillButton label="На главную" onPress={() => router.replace('/')} />
      </SafeAreaView>
    );
  }

  const isLoaded = trackId === track.id;
  const isPlaying = isLoaded && playing;
  const mix = effectiveMix(track);
  const meta = [
    track.bpm ? `${Math.round(track.bpm)} BPM` : null,
    track.key,
    `${formatTime(isLoaded ? position : 0)} / ${formatTime(track.duration ?? duration)}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <View style={styles.top}>
        <IconButton label="Свернуть в мини-плеер" onPress={() => router.back()}>
          <ChevronDown size={18} color={studio.textPrimary} />
        </IconButton>
        <PillButton
          label="Сохранить"
          onPress={() => Alert.alert('Экспорт', 'Сохранение в MP3 и WAV появится в следующей сборке.')}
        />
      </View>

      <ScrollView contentContainerStyle={styles.content} bounces={false}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isPlaying ? 'Пауза' : 'Играть'}
          onPress={toggle}
          style={{ alignSelf: 'center' }}
        >
          <Vinyl size={220} mix={mix} playing={isPlaying} bpm={track.bpm} />
        </Pressable>

        <View style={{ alignItems: 'center', gap: 4, marginTop: spacing[6] }}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[type.title, { textAlign: 'center' }]}>
            {track.title}
          </Text>
          <Text style={type.mono}>{meta}</Text>
          {track.demo && DEMO_MODE && <Text style={[type.caption, { fontSize: 11 }]}>Демо без звука: бэкенд ещё не подключён</Text>}
        </View>

        <View style={{ marginTop: 14 }}>
          <Segmented
            accessibilityLabel="Пресет"
            options={PRESETS.map((p) => ({ id: p.id, label: p.label }))}
            value={track.preset}
            onChange={(p) => setPreset(track.id, p)}
          />
        </View>

        <View style={styles.transport}>
          <IconButton label={isPlaying ? 'Пауза' : 'Играть'} filled onPress={toggle}>
            {isPlaying ? (
              <Pause size={16} color={studio.onPrimary} fill={studio.onPrimary} />
            ) : (
              <Play size={16} color={studio.onPrimary} fill={studio.onPrimary} />
            )}
          </IconButton>
          <Waveform
            seed={track.id}
            position={isLoaded ? position : 0}
            duration={track.duration ?? duration}
            onSeek={seek}
          />
        </View>

        <View style={{ marginTop: spacing[4] }}>
          <SectionLabel>Дорожки</SectionLabel>
          {STEM_ORDER.map((s) => {
            const muted = track.muted.includes(s);
            const soloed = track.solo.includes(s);
            const silent = mix[s] === 0;
            const level = track.mix[s];
            return (
              <View key={s} style={styles.stemRow}>
                <View
                  style={[
                    styles.dot,
                    silent
                      ? { borderWidth: 1, borderColor: '#FFFFFF40' }
                      : { backgroundColor: stem[s], shadowColor: stem[s], shadowOpacity: 0.9, shadowRadius: 6 },
                  ]}
                />
                <Text style={[type.bodyStrong, { width: 82, color: silent ? studio.textSecondary : studio.textPrimary }]}>
                  {STEM_LABEL[s]}
                </Text>
                <Fader
                  accessibilityLabel={`Громкость: ${STEM_LABEL[s]}`}
                  value={level}
                  color={stem[s]}
                  disabled={silent}
                  onChange={(v) => setStemVolume(track.id, s, v)}
                />
                <Text style={[type.mono, { fontSize: 11, width: 38, textAlign: 'right' }]}>
                  {level === 0 ? 'выкл' : `${Math.round(level * 100)}%`}
                </Text>
                <MS label="M" on={muted} a11y={`${muted ? 'Включить' : 'Заглушить'} ${STEM_LABEL[s]}`} onPress={() => toggleMute(track.id, s)} />
                <MS label="S" on={soloed} a11y={`Соло ${STEM_LABEL[s]}`} onPress={() => toggleSolo(track.id, s)} />
              </View>
            );
          })}
        </View>
      </ScrollView>

      <View accessibilityRole="toolbar" style={styles.tools}>
        {TOOLS.map((t) => (
          <Pressable
            key={t.id}
            accessibilityRole="button"
            accessibilityLabel={t.cap}
            onPress={() => Alert.alert(t.cap, 'Инструмент появится в следующей сборке.')}
            style={styles.tool}
          >
            <View style={styles.toolIcon}>
              <Text style={[type.mono, { fontSize: 12, color: studio.textPrimary }]}>{t.glyph}</Text>
            </View>
            <Text style={[type.caption, { fontSize: 11 }]}>{t.cap}</Text>
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}

function MS({ label, on, a11y, onPress }: { label: string; on: boolean; a11y: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel={a11y}
      onPress={onPress}
      hitSlop={4}
      style={[styles.ms, on && { backgroundColor: studio.primary, borderColor: studio.primary }]}
    >
      <Text style={[type.tab, { fontSize: 12, letterSpacing: 0, color: on ? studio.onPrimary : studio.textSecondary }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing[4] },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: GUTTER,
    paddingTop: spacing[2],
  },
  // Top padding leaves room for the record's glow, which a ScrollView would clip.
  content: { paddingHorizontal: GUTTER, paddingTop: spacing[6], paddingBottom: spacing[6] },
  transport: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], marginTop: spacing[4] },
  stemRow: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 44 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  ms: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: studio.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tools: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: studio.hairline,
    paddingTop: 10,
    paddingHorizontal: GUTTER,
  },
  tool: { flex: 1, alignItems: 'center', gap: 5, paddingVertical: 6 },
  toolIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: studio.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
