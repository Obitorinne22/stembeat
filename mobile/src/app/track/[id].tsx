// One track screen: record, presets, transport, stems (volume, mute, solo) and tools.
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronDown, Pause, Play, SlidersVertical } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Fader } from '@/components/Fader';
import { SaveButton } from '@/components/SaveButton';
import { ToolSheet, type ToolId } from '@/components/ToolSheet';
import { useTopInset } from '@/components/useTopInset';
import { IconButton, PillButton, Segmented, SectionLabel } from '@/components/ui';
import { Vinyl } from '@/components/Vinyl';
import { Waveform } from '@/components/Waveform';
import { formatTime, load, seek, toggle, usePlayer } from '@/lib/player';
import { PRESETS } from '@/lib/presets';
import { effectiveMix, toolsOf, useStore } from '@/lib/store';
import { LOOPS, signed, transposeKey } from '@/lib/tools';
import { GUTTER, spacing, stem, STEM_LABEL, STEM_ORDER, studio, type } from '@/theme';

/** Swipe up on the stems to open the console («Пульт»). */
const swipeUp = (open: () => void) =>
  PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => g.dy < -12 && Math.abs(g.dy) > Math.abs(g.dx) * 2,
    onPanResponderRelease: (_, g) => {
      if (g.dy < -40) open();
    },
  });

export default function TrackScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const track = useStore((s) => s.tracks.find((t) => t.id === id));
  const setPreset = useStore((s) => s.setPreset);
  const setStemVolume = useStore((s) => s.setStemVolume);
  const toggleMute = useStore((s) => s.toggleMute);
  const toggleSolo = useStore((s) => s.toggleSolo);
  const { playing, position, duration, trackId } = usePlayer();
  const [sheet, setSheet] = useState<ToolId | null>(null);
  const topInset = useTopInset();
  const [pultSwipe] = useState(() => swipeUp(() => router.push({ pathname: '/mixer/[id]', params: { id } })));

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
  const tools = toolsOf(track);
  const meta = [
    track.bpm ? `${Math.round(track.bpm * tools.tempo)} BPM` : null,
    transposeKey(track.key, tools.key),
    `${formatTime(isLoaded ? position : 0)} / ${formatTime(track.duration ?? duration)}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={{ flex: 1 }}>
      {/* The record's glow runs under the top buttons, which float over it with no bar behind. */}
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: topInset + 72 }]} bounces={false}>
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
          {track.demo && (
            <Text style={[type.caption, { fontSize: 11, textAlign: 'center' }]}>
              Без сервера играет оригинал. Дорожки разделятся, когда подключим сервер.
            </Text>
          )}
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

        <View style={{ marginTop: spacing[4] }} {...pultSwipe.panHandlers}>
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

      <View style={[styles.top, { top: topInset + spacing[2] }]} pointerEvents="box-none">
        <IconButton label="Свернуть в мини-плеер" onPress={() => router.back()}>
          <ChevronDown size={18} color={studio.textPrimary} />
        </IconButton>
        <SaveButton track={track} />
      </View>

      <View accessibilityRole="toolbar" style={styles.tools}>
        {/* «Пульт» leads the toolbar, filled white so it reads as the main tool. */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Пульт"
          accessibilityHint="Открывает микшерный пульт: фейдеры, эквалайзер, панорама"
          onPress={() => router.push({ pathname: '/mixer/[id]', params: { id: track.id } })}
          style={styles.tool}
        >
          <View style={[styles.toolIcon, { backgroundColor: studio.primary, borderColor: studio.primary }]}>
            <SlidersVertical size={18} color={studio.onPrimary} />
          </View>
          <Text style={[type.caption, { fontSize: 11, color: studio.textPrimary }]}>Пульт</Text>
        </Pressable>
        {(
          [
            { id: 'tempo', glyph: `${tools.tempo}×`, cap: 'Темп', on: tools.tempo !== 1 },
            { id: 'key', glyph: signed(tools.key), cap: 'Тон', on: tools.key !== 0 },
            { id: 'loop', glyph: tools.loop ? LOOPS[tools.loop].split(' ')[0] : 'A–B', cap: 'Луп', on: tools.loop > 0 },
            { id: 'metro', glyph: '♩', cap: 'Метроном', on: tools.metro },
            { id: 'fx', glyph: 'FX', cap: 'Эффекты', on: tools.fx.reverb > 0 || tools.fx.echo > 0 || tools.fx.filter !== 0.5 },
          ] as { id: ToolId; glyph: string; cap: string; on: boolean }[]
        ).map((t) => (
          <Pressable
            key={t.id}
            accessibilityRole="button"
            accessibilityLabel={t.cap}
            accessibilityState={{ selected: t.on }}
            onPress={() => setSheet(t.id)}
            style={styles.tool}
          >
            <View style={[styles.toolIcon, t.on && { backgroundColor: '#FFFFFF14', borderColor: studio.textPrimary }]}>
              <Text style={[type.mono, { fontSize: 12, color: studio.textPrimary }]}>{t.glyph}</Text>
            </View>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[type.caption, { fontSize: 11, color: t.on ? studio.textPrimary : studio.textSecondary }]}
            >
              {t.cap}
            </Text>
          </Pressable>
        ))}
      </View>
      <ToolSheet track={track} tool={sheet} onClose={() => setSheet(null)} />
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
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: GUTTER,
  },
  content: { paddingHorizontal: GUTTER, paddingBottom: spacing[6] },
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
    paddingHorizontal: spacing[3],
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
