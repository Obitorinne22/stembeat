// One track screen, fitted to the phone with no scrolling (user asked, 2026-11-09): the art (Hella Sound:
// paper frame, mask with the EQ mouth) takes whatever height is left after title, presets, transport,
// stem lanes and the tools island.
import { router, useLocalSearchParams } from 'expo-router';
import { Heart, Mic, Pause, Pencil, Play, Send, SlidersHorizontal, SlidersVertical } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, Animated, PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Fader } from '@/components/Fader';
import { DockPanel, dockCard } from '@/components/DockPanel';
import { Grabber } from '@/components/Grabber';
import { useDragToClose } from '@/components/useDragToClose';
import { Halftone } from '@/components/Halftone';
import { RepeatButton, ShuffleButton } from '@/components/PlayModeButtons';
import { SaveButton } from '@/components/SaveButton';
import { SwipeTrack } from '@/components/SwipeTrack';
import { ToolSheet, type ToolId } from '@/components/ToolSheet';
import { TrackInfoSheet } from '@/components/TrackInfoSheet';
import { useTopInset } from '@/components/useTopInset';
import { TrackArt } from '@/components/TrackArt';
import { IconButton, PillButton, SectionLabel } from '@/components/ui';
import { Waveform } from '@/components/Waveform';
import { useAuth } from '@/lib/auth';
import { camelotLabel, parseKey } from '@/lib/camelot';
import { coverUri } from '@/lib/files';
import { resplit } from '@/lib/jobs';
import { closePlayer, formatTime, liveVolume, load, retryStems, seek, skipNext, skipPrev, toggle, usePlayer } from '@/lib/player';
import { PRESETS, type Mix } from '@/lib/presets';
import { effectiveMix, toolsOf, useStore } from '@/lib/store';
import { eqActive, eqOf } from '@/lib/eq';
import { LOOPS, signed, transposeKey } from '@/lib/tools';
import { dock, GUTTER, spacing, stem, STEM_LABEL, STEM_ORDER, studio, type, font } from '@/theme';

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
  const drag = useDragToClose(() => router.back(), 110);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const [info, setInfo] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const author = useAuth((s) => s.profile?.username ?? null);
  const updateTrack = useStore((s) => s.updateTrack);
  const [pultSwipe] = useState(() => swipeUp(() => router.push({ pathname: '/mixer/[id]', params: { id } })));

  const problem = usePlayer((s) => s.problem);
  const stemsPending = usePlayer((s) => s.stemsPending);
  // When the player moves on from this screen's track (end of track, swipe, lock screen or
  // headphones), this screen follows it.
  useEffect(
    () =>
      usePlayer.subscribe((s, prev) => {
        if (prev.trackId === id && s.trackId && s.trackId !== id) {
          usePlayer.setState({ advancedTo: null });
          router.setParams({ id: s.trackId });
        }
      }),
    [id],
  );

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
  const eqOn = eqActive(eqOf(tools.eq));
  const bpmNow = track.bpm ? Math.round(track.bpm * tools.tempo) : null;
  const keyNow = transposeKey(track.key, tools.key);
  const parsed = parseKey(keyNow);
  const cam = parsed ? camelotLabel(parsed) : null;
  const meta = [bpmNow ? `${bpmNow} BPM` : null, keyNow].filter(Boolean).join(' · ');

  return (
    <Animated.View style={[{ flex: 1, backgroundColor: studio.backgroundBody }, drag.style]}>
    <SafeAreaView edges={['left', 'right']} style={{ flex: 1 }}>
      {/* The record's glow runs under the top buttons, which float over it with no bar behind. */}
      <View style={[styles.content, { paddingTop: topInset + 72 }]}>
        <View
          style={styles.recordArea}
          onLayout={(e) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        >
          {area.h > 0 && (
            <SwipeTrack onNext={skipNext} onPrev={skipPrev}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isPlaying ? 'Пауза' : 'Играть'}
              accessibilityHint="Смахни влево или вправо, чтобы переключить трек"
              onPress={toggle}
            >
              <TrackArt
                width={area.w}
                height={Math.max(96, Math.min(300, area.h - 4))}
                cover={coverUri(track)}
                playing={isPlaying && !loadingAudio}
                bpm={track.bpm ? track.bpm * tools.tempo : null}
                beatBpm={track.bpm}
                beatOffset={track.beatOffset}
              />
            </Pressable>
            </SwipeTrack>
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
            {/* Zine boxes: BPM on red, key and Camelot outlined, then the time. */}
            <View style={styles.meta}>
              {bpmNow ? (
                <View style={[styles.metaBox, styles.metaRed]}>
                  <Text style={[styles.metaText, { color: studio.onPrimary }]}>{bpmNow} BPM</Text>
                </View>
              ) : null}
              {keyNow ? (
                <View style={styles.metaBox}>
                  <Text style={styles.metaText}>{keyNow}</Text>
                </View>
              ) : null}
              {cam ? (
                <View style={styles.metaBox}>
                  <Text style={styles.metaText}>{cam}</Text>
                </View>
              ) : null}
              <Text style={type.mono}>
                <PlayedTime live={isLoaded} />
                {` / ${formatTime(track.duration ?? duration)}`}
                {track.demo ? ' · демо' : ''}
              </Text>
            </View>
          </Pressable>
          {noStems ? (
            <View accessibilityRole="alert" style={styles.warn}>
              <Text style={[type.caption, { fontSize: 12, color: studio.textPrimary }]}>
                {track.demo
                  ? 'Трек не разделён: сервер был недоступен при загрузке. Играет оригинал, ползунки дорожек не работают.'
                  : problem === 'gone'
                    ? 'На сервере нет дорожек этого трека. Играет оригинал, ползунки дорожек не работают.'
                    : problem === 'stems'
                      ? 'Дорожки не скачались на телефон. Играет оригинал, поэтому вокал не убирается. Проверь интернет и скачай снова.'
                    : 'Сервер разделения не отвечает. Играет оригинал, ползунки дорожек не работают.'}
              </Text>
              <View style={{ flexDirection: 'row', gap: spacing[2] }}>
                {problem === 'stems' ? (
                  <PillButton small label="Скачать снова" onPress={() => retryStems(track)} />
                ) : (
                  <PillButton small label={splitting ? 'Отправляю…' : 'Разделить заново'} disabled={splitting} onPress={splitAgain} />
                )}
                <PillButton
                  small
                  variant="outline"
                  label="Проверка"
                  onPress={() => router.push({ pathname: '/diag', params: { id: track.id } })}
                />
              </View>
            </View>
          ) : isLoaded && stemsPending ? (
            // The original plays while the four stems download: until then a mode cannot take the
            // voice out, so say so instead of «Бит» that seems to do nothing (user report 2026-12-21).
            <View accessibilityRole="alert" style={styles.warn}>
              <Text style={[type.caption, { fontSize: 12, color: studio.textPrimary }]}>
                Загружаю дорожки… Пока играет оригинал: режимы и ползунки заработают, как только дорожки скачаются.
              </Text>
            </View>
          ) : null}
        </View>

        {/* Mode chips like SoundCloud's filter chips (filled pills in a scrolling row), in the xerox
            look: Oswald caps, the picked one is toner-on-paper with a faint halftone, and four stem dots
            show what plays in each mode (user, 2026-11-28). «Свой микс» is lit when the faders match no
            preset and opens the console to build one. */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginTop: 10, marginHorizontal: -GUTTER, flexGrow: 0 }}
          contentContainerStyle={{ paddingHorizontal: GUTTER, gap: 8 }}
        >
          {PRESETS.map((p) => (
            <Chip key={p.id} label={p.label} mix={p.mix} on={track.preset === p.id} onPress={() => setPreset(track.id, p.id)} />
          ))}
          <Chip
            label="Свой микс"
            on={track.preset === null}
            onPress={() => router.push({ pathname: '/mixer/[id]', params: { id: track.id } })}
          />
        </ScrollView>

        <View style={styles.transport}>
          <ShuffleButton />
          <IconButton label={isPlaying ? 'Пауза' : 'Играть'} filled onPress={toggle}>
            {isPlaying ? (
              <Pause size={16} color={studio.onPrimary} fill={studio.onPrimary} />
            ) : (
              <Play size={16} color={studio.onPrimary} fill={studio.onPrimary} />
            )}
          </IconButton>
          <LiveWaveform seed={track.id} live={isLoaded} duration={track.duration ?? duration} />
          <RepeatButton />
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
                <Text
                  numberOfLines={1}
                  style={[type.tab, { width: 84, fontSize: 14, letterSpacing: 0, color: silent ? studio.textMuted : stem[s] }]}
                >
                  {STEM_LABEL[s]}
                </Text>
                <Fader
                  seed={`${track.id}-${s}`}
                  accessibilityLabel={`Громкость: ${STEM_LABEL[s]}`}
                  value={level}
                  color={stem[s]}
                  disabled={silent}
                  onChange={(v) => setStemVolume(track.id, s, v)}
                  onLive={(v) => liveVolume(track.id, s, v)}
                  showLevel
                />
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

      {/* Grabber, not a chevron: pull this strip down (or tap the bar) to fold into the mini-player. */}
      <View {...drag.handlers} style={[styles.top, { top: topInset }]}>
        <Grabber label="Свернуть в мини-плеер" onClose={() => router.back()} style={styles.grab} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}>
          {/* Step 2 of «Создать» is recording a verse: it gets the labelled button, publishing is
              secondary (audit 2026-12-17: the first session must not push towards publishing). */}
          <PillButton
            label="Записать"
            small
            icon={<Mic size={14} color={studio.textPrimary} />}
            accessibilityLabel="Записать куплет на этот бит"
            disabled={track.status !== 'done'}
            onPress={() => router.push({ pathname: '/studio/[id]', params: { id: track.id } })}
          />
          <IconButton
            label="Выложить на Сцену"
            disabled={track.status !== 'done'}
            onPress={() => router.push({ pathname: '/publish/[id]', params: { id: track.id } })}
          >
            <Send size={16} color={studio.textPrimary} />
          </IconButton>
          <SaveButton track={track} />
        </View>
      </View>

      {/* White island like the dock under the tabs (2026-12-24 reference). */}
      <DockPanel>
        {/* No flex: 1 here: inside an auto-height island it collapsed the row to zero height (v0.7 bug). */}
        <View accessibilityRole="toolbar" style={[dockCard, { flexDirection: 'row', paddingVertical: 9, paddingHorizontal: 4 }]}>
          {/* «Пульт» leads the island, filled white so it reads as the main tool. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Пульт"
            accessibilityHint="Открывает микшерный пульт: фейдеры, эквалайзер, панорама"
            onPress={() => router.push({ pathname: '/mixer/[id]', params: { id: track.id } })}
            style={styles.tool}
          >
            <View style={[styles.toolIcon, { backgroundColor: dock.ink, borderColor: dock.ink }]}>
              <SlidersVertical size={18} color={dock.card} />
            </View>
            <Text style={[type.caption, { fontSize: 10, color: dock.textPrimary, fontWeight: '600' }]}>Пульт</Text>
          </Pressable>
          {(
            [
              { id: 'tempo', glyph: `${tools.tempo}×`, cap: 'Темп', on: tools.tempo !== 1 },
              { id: 'key', glyph: signed(tools.key), cap: 'Тон', on: tools.key !== 0 },
              { id: 'loop', glyph: tools.loop ? LOOPS[tools.loop].split(' ')[0] : 'A–B', cap: 'Луп', on: tools.loop > 0 },
              { id: 'metro', glyph: '♩', cap: 'Клик', on: tools.metro },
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
              <View style={[styles.toolIcon, t.on && { backgroundColor: dock.highlight, borderColor: dock.ink }]}>
                <Text style={[type.num, { fontSize: 12, color: dock.textPrimary }]}>{t.glyph}</Text>
              </View>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[type.caption, { fontSize: 10, color: t.on ? dock.textPrimary : dock.textSecondary }]}
              >
                {t.cap}
              </Text>
            </Pressable>
          ))}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Эквалайзер"
            accessibilityHint="10 полос на весь микс, живой спектр и пресеты"
            accessibilityState={{ selected: eqOn }}
            onPress={() => router.push({ pathname: '/eq/[id]', params: { id: track.id } })}
            style={styles.tool}
          >
            <View style={[styles.toolIcon, eqOn && { backgroundColor: dock.highlight, borderColor: dock.ink }]}>
              <SlidersHorizontal size={17} color={dock.textPrimary} />
            </View>
            <Text numberOfLines={1} adjustsFontSizeToFit style={[type.caption, { fontSize: 10, color: eqOn ? dock.textPrimary : dock.textSecondary }]}>
              EQ
            </Text>
          </Pressable>
        </View>
      </DockPanel>
      <ToolSheet track={track} tool={sheet} onClose={() => setSheet(null)} />
      {info && <TrackInfoSheet track={track} visible onClose={() => setInfo(false)} />}
    </SafeAreaView>
    </Animated.View>
  );
}

function Chip({ label, on, mix, onPress }: { label: string; on: boolean; mix?: Mix; onPress: () => void }) {
  const fg = on ? studio.onPrimary : studio.textPrimary;
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: on }}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, on && styles.chipOn, pressed && { opacity: 0.8 }]}
    >
      {on ? <Halftone kind="paper" width="100%" height="100%" scale={0.7} style={[StyleSheet.absoluteFill, { opacity: 0.06 }]} /> : null}
      {mix ? (
        <View style={styles.stemDots}>
          {STEM_ORDER.map((s) => (
            <View
              key={s}
              style={[styles.stemDot, { backgroundColor: mix[s] > 0.5 ? stem[s] : on ? '#00000026' : '#FFFFFF24' }]}
            />
          ))}
        </View>
      ) : (
        <SlidersVertical size={13} color={fg} />
      )}
      <Text numberOfLines={1} style={[styles.chipText, { color: fg }]}>
        {label}
      </Text>
    </Pressable>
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
    borderColor: studio.red,
    backgroundColor: `${studio.red}1F`,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing[4] },
  top: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: GUTTER,
    paddingTop: 22,
    paddingBottom: 4,
  },
  grab: { position: 'absolute', top: 2, left: '50%', marginLeft: -32 },
  content: { flex: 1, paddingHorizontal: GUTTER, paddingBottom: spacing[2] },
  recordArea: { flex: 1, minHeight: 96, alignItems: 'center', justifyContent: 'center' },
  transport: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], marginTop: spacing[2] },
  stemRow: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 42 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'center', marginTop: 4 },
  metaBox: { borderWidth: 1.5, borderColor: studio.textPrimary, paddingHorizontal: 7, paddingVertical: 1 },
  metaRed: { backgroundColor: studio.textPrimary, borderColor: studio.textPrimary },
  metaText: { ...font.bold, fontSize: 13, letterSpacing: 0, color: studio.textPrimary },
  chip: {
    height: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 13,
    borderRadius: 999,
    overflow: 'hidden',
    backgroundColor: '#1E1E1E',
  },
  chipOn: { backgroundColor: studio.primary },
  chipText: { ...font.semibold, fontSize: 15, letterSpacing: -0.2 },
  stemDots: { width: 12, height: 12, flexDirection: 'row', flexWrap: 'wrap', gap: 2 },
  stemDot: { width: 5, height: 5, borderRadius: 2.5 },
  ms: {
    width: 32,
    height: 32,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: studio.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tool: { flex: 1, alignItems: 'center', gap: 4 },
  toolIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: dock.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
