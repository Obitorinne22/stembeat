// One track screen, fitted to the phone with no scrolling (user asked, 2026-11-09): the record takes
// whatever height is left after title, presets, transport, stems and the tools island.
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronDown, Heart, Mic, Pause, Pencil, Play, Send, SlidersVertical } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Fader } from '@/components/Fader';
import { Glass } from '@/components/Glass';
import { SaveButton } from '@/components/SaveButton';
import { ToolSheet, type ToolId } from '@/components/ToolSheet';
import { TrackInfoSheet } from '@/components/TrackInfoSheet';
import { useTopInset } from '@/components/useTopInset';
import { IconButton, PillButton, Segmented, SectionLabel } from '@/components/ui';
import { Vinyl } from '@/components/Vinyl';
import { Waveform } from '@/components/Waveform';
import { useAuth } from '@/lib/auth';
import { coverUri } from '@/lib/files';
import { resplit } from '@/lib/jobs';
import { closePlayer, formatTime, liveVolume, load, seek, toggle, usePlayer } from '@/lib/player';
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

/** The played time, on its own subscription to the player's position. */
function PlayedTime({ live }: { live: boolean }) {
  const position = usePlayer((p) => p.position);
  return <>{formatTime(live ? position : 0)}</>;
}

function LiveWaveform({ seed, live, duration }: { seed: string; live: boolean; duration: number }) {
  const position = usePlayer((p) => p.position);
  return <Waveform seed={seed} position={live ? position : 0} duration={duration} onSeek={seek} />;
}

export default function TrackScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const track = useStore((s) => s.tracks.find((t) => t.id === id));
  const setPreset = useStore((s) => s.setPreset);
  const setStemVolume = useStore((s) => s.setStemVolume);
  const toggleMute = useStore((s) => s.toggleMute);
  const toggleSolo = useStore((s) => s.toggleSolo);
  // Position changes 4×/s: only the small pieces that show it subscribe to it (PlayedTime, the
  // waveform), so the faders and the record are not re-rendered on every tick.
  const playing = usePlayer((p) => p.playing);
  // The record turns only while there is sound: no spinning in silence while the stems load.
  const loadingAudio = usePlayer((p) => p.loading);
  const duration = usePlayer((p) => p.duration);
  const trackId = usePlayer((p) => p.trackId);
  const [sheet, setSheet] = useState<ToolId | null>(null);
  const topInset = useTopInset();
  const [area, setArea] = useState({ w: 0, h: 0 });
  const [info, setInfo] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const author = useAuth((s) => s.profile?.username ?? null);
  const updateTrack = useStore((s) => s.updateTrack);
  const [pultSwipe] = useState(() => swipeUp(() => router.push({ pathname: '/mixer/[id]', params: { id } })));

  // Auto-advance: when the player moves on to the next track by itself, this screen follows it.
  const advancedTo = usePlayer((s) => s.advancedTo);
  const problem = usePlayer((s) => s.problem);
  useEffect(() => {
    if (advancedTo && advancedTo !== id) {
      usePlayer.setState({ advancedTo: null });
      router.setParams({ id: advancedTo });
    }
  }, [advancedTo, id]);

  useEffect(() => {
    if (track?.status === 'done') load(track);
  }, [track?.id, track?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!track) {
    return (
      <SafeAreaView style={styles.center}>
        <Text style={type.title}>Трек не найден</Text>
        <PillButton label="В Студию" onPress={() => router.replace('/studio')} />
      </SafeAreaView>
    );
  }

  const isLoaded = trackId === track.id;
  // No stems behind the faders: a demo track, or the server lost the track / does not answer.
  const noStems = track.demo || (!!problem && isLoaded);
  const splitAgain = async () => {
    setSplitting(true);
    try {
      await resplit(track.id);
      closePlayer();
      router.replace({ pathname: '/processing/[id]', params: { id: track.id } });
    } catch (e) {
      Alert.alert('Не получилось разделить', (e as Error).message);
    } finally {
      setSplitting(false);
    }
  };
  const isPlaying = isLoaded && playing;
  const mix = effectiveMix(track);
  const tools = toolsOf(track);
  const meta = [track.bpm ? `${Math.round(track.bpm * tools.tempo)} BPM` : null, transposeKey(track.key, tools.key)]
    .filter(Boolean)
    .join(' · ');

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={{ flex: 1 }}>
      {/* The record's glow runs under the top buttons, which float over it with no bar behind. */}
      <View style={[styles.content, { paddingTop: topInset + 60 }]}>
        <View
          style={styles.recordArea}
          onLayout={(e) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        >
          {area.h > 0 && (
            <Pressable accessibilityRole="button" accessibilityLabel={isPlaying ? 'Пауза' : 'Играть'} onPress={toggle}>
              <Vinyl
                size={Math.max(96, Math.min(240, area.h - 8, area.w - 40))}
                mix={mix}
                playing={isPlaying && !loadingAudio}
                bpm={track.bpm}
                rate={tools.tempo}
                beatOffset={track.beatOffset}
                cover={coverUri(track)}
              />
            </Pressable>
          )}
        </View>

        <View style={{ alignItems: 'center', gap: 2, marginTop: spacing[2] }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3], alignSelf: 'stretch' }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={track.liked ? 'Убрать из понравившихся' : 'Нравится'}
              onPress={() => updateTrack(track.id, { liked: !track.liked })}
              hitSlop={10}
            >
              <Heart
                size={22}
                color={track.liked ? stem.vocals : studio.textSecondary}
                fill={track.liked ? stem.vocals : 'transparent'}
              />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${track.title}. Изменить название и обложку`}
              onPress={() => setInfo(true)}
              style={{ flex: 1, alignItems: 'center' }}
            >
              <Text numberOfLines={1} adjustsFontSizeToFit style={[type.title, { textAlign: 'center' }]}>
                {track.title}
              </Text>
              {author ? <Text style={[type.caption, { fontSize: 13, color: studio.textPrimary }]}>{author}</Text> : null}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Изменить название и обложку"
              onPress={() => setInfo(true)}
              hitSlop={10}
            >
              <Pencil size={20} color={studio.textSecondary} />
            </Pressable>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${meta}. Открыть проверку сервера и звука`}
            onPress={() => router.push({ pathname: '/diag', params: { id: track.id } })}
            hitSlop={6}
          >
            <Text style={type.mono}>
              {meta ? `${meta} · ` : ''}
              <PlayedTime live={isLoaded} />
              {` / ${formatTime(track.duration ?? duration)}`}
              {track.demo ? ' · демо' : ''}
            </Text>
          </Pressable>
          {noStems ? (
            <View accessibilityRole="alert" style={styles.warn}>
              <Text style={[type.caption, { fontSize: 12, color: studio.textPrimary }]}>
                {track.demo
                  ? 'Трек не разделён: сервер был недоступен при загрузке. Играет оригинал, ползунки дорожек не работают.'
                  : problem === 'gone'
                    ? 'На сервере нет дорожек этого трека. Играет оригинал, ползунки дорожек не работают.'
                    : 'Сервер разделения не отвечает. Играет оригинал, ползунки дорожек не работают.'}
              </Text>
              <View style={{ flexDirection: 'row', gap: spacing[2] }}>
                <PillButton small label={splitting ? 'Отправляю…' : 'Разделить заново'} disabled={splitting} onPress={splitAgain} />
                <PillButton
                  small
                  variant="outline"
                  label="Проверка"
                  onPress={() => router.push({ pathname: '/diag', params: { id: track.id } })}
                />
              </View>
            </View>
          ) : null}
        </View>

        <View style={{ marginTop: 10 }}>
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
          <LiveWaveform seed={track.id} live={isLoaded} duration={track.duration ?? duration} />
        </View>

        <View style={{ marginTop: spacing[2] }} {...pultSwipe.panHandlers}>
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
                  onLive={(v) => liveVolume(track.id, s, v)}
                />
                <Text style={[type.mono, { fontSize: 11, width: 38, textAlign: 'right' }]}>
                  {level === 0 ? 'выкл' : `${Math.round(level * 100)}%`}
                </Text>
                <MS
                  label="M"
                  on={muted}
                  a11y={`${muted ? 'Включить' : 'Заглушить'} ${STEM_LABEL[s]}`}
                  onPress={() => toggleMute(track.id, s)}
                />
                <MS label="S" on={soloed} a11y={`Соло ${STEM_LABEL[s]}`} onPress={() => toggleSolo(track.id, s)} />
              </View>
            );
          })}
        </View>
      </View>

      <View style={[styles.top, { top: topInset + spacing[2] }]} pointerEvents="box-none">
        <IconButton label="Свернуть в мини-плеер" onPress={() => router.back()}>
          <ChevronDown size={18} color={studio.textPrimary} />
        </IconButton>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}>
          <IconButton
            label="Студия: записать голос на этот трек"
            onPress={() => router.push({ pathname: '/studio/[id]', params: { id: track.id } })}
          >
            <Mic size={17} color={studio.textPrimary} />
          </IconButton>
          {/* A labelled button, not a bare icon: users did not find publishing behind the paper plane. */}
          <PillButton
            label="На Сцену"
            small
            icon={<Send size={14} color={studio.textPrimary} />}
            accessibilityLabel="Выложить на Сцену"
            disabled={track.status !== 'done'}
            onPress={() => router.push({ pathname: '/publish/[id]', params: { id: track.id } })}
          />
          <SaveButton track={track} />
        </View>
      </View>

      <Glass strong island glow style={styles.tools}>
        {/* No flex: 1 here: inside an auto-height island it collapsed the row to zero height (v0.7 bug). */}
        <View accessibilityRole="toolbar" style={{ flexDirection: 'row' }}>
          {/* «Пульт» leads the island, filled white so it reads as the main tool. */}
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
            <Text style={[type.caption, { fontSize: 10, color: studio.textPrimary }]}>Пульт</Text>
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
                <Text style={[type.num, { fontSize: 12 }]}>{t.glyph}</Text>
              </View>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[type.caption, { fontSize: 10, color: t.on ? studio.textPrimary : studio.textSecondary }]}
              >
                {t.cap}
              </Text>
            </Pressable>
          ))}
        </View>
      </Glass>
      <ToolSheet track={track} tool={sheet} onClose={() => setSheet(null)} />
      {info && <TrackInfoSheet track={track} visible onClose={() => setInfo(false)} />}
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
  warn: {
    alignSelf: 'stretch',
    marginTop: 6,
    padding: 10,
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: `${stem.drums}88`,
    backgroundColor: `${stem.drums}1F`,
  },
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
  content: { flex: 1, paddingHorizontal: GUTTER, paddingBottom: spacing[2] },
  recordArea: { flex: 1, minHeight: 96, alignItems: 'center', justifyContent: 'center' },
  transport: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], marginTop: spacing[2] },
  stemRow: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 42 },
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
    flexShrink: 0,
    marginHorizontal: spacing[4],
    marginBottom: spacing[2],
    borderRadius: 36,
    paddingVertical: 8,
    paddingHorizontal: 6,
  },
  tool: { flex: 1, alignItems: 'center', gap: 4 },
  toolIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
