// One track screen, fitted to the phone with no scrolling (user asked, 2026-11-09): the art (Hella Sound:
// paper frame, mask with the EQ mouth) takes whatever height is left after title, presets, transport,
// stem lanes and the tools island.
import { router, useLocalSearchParams } from 'expo-router';
import { Download, Heart, Mic, Pause, Pencil, Play, Send, SlidersHorizontal, SlidersVertical, type LucideIcon } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Alert, PanResponder, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Fader } from '@/components/Fader';
import { DOCK_CARD_RADIUS, DockPanel, dockCard } from '@/components/DockPanel';
import { Grabber } from '@/components/Grabber';
import { PullScreen, PullStrip, usePull } from '@/components/pull';
import { RepeatButton, ShuffleButton } from '@/components/PlayModeButtons';
import { SaveButton } from '@/components/SaveButton';
import { SwipeTrack } from '@/components/SwipeTrack';
import { ToolSheet, type ToolId } from '@/components/ToolSheet';
import { TrackInfoSheet } from '@/components/TrackInfoSheet';
import { useTopInset } from '@/components/useTopInset';
import { Backdrop } from '@/components/Backdrop';
import { TrackArt } from '@/components/TrackArt';
import { IconButton, PillButton, SectionLabel } from '@/components/ui';
import { Waveform } from '@/components/Waveform';
import { jobState } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { camelotLabel, parseKey } from '@/lib/camelot';
import { coverUri } from '@/lib/files';
import { resplit } from '@/lib/jobs';
import { closePlayer, formatTime, liveVolume, load, retryStems, seek, skipNext, skipPrev, toggle, usePlayer } from '@/lib/player';
import { PRESETS } from '@/lib/presets';
import { effectiveMix, toolsOf, useStore } from '@/lib/store';
import { eqActive, eqOf } from '@/lib/eq';
import { LOOPS, signed, transposeKey } from '@/lib/tools';
import { dock, GUTTER, spacing, stem, STEM_LABEL, STEM_ORDER, studio, type, font, themed, tint } from '@/theme';
import { tr } from '@/lib/i18n';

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
  const { height: windowH } = useWindowDimensions();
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
  const pull = usePull();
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

  // A lost connection mends itself: a few quiet tries before the user has to press anything. Never
  // while the original is playing, because swapping the sound would cut it.
  const tries = useRef(0);
  const broken = trackId === id && (problem === 'offline' || problem === 'stems');
  useEffect(() => {
    tries.current = 0;
  }, [id]);
  useEffect(() => {
    // Healthy for a while = the next break gets its own three tries. Not at once: a retry clears
    // the problem while it loads, and counting from zero each time would never stop.
    if (!broken) {
      const calm = setTimeout(() => (tries.current = 0), 60000);
      return () => clearTimeout(calm);
    }
    if (playing) return;
    let timer: ReturnType<typeof setTimeout>;
    const again = () => {
      if (tries.current >= 3) return;
      timer = setTimeout(async () => {
        tries.current += 1;
        const fresh = useStore.getState().tracks.find((x) => x.id === id);
        const ok = !!fresh?.jobId && (await jobState(fresh.jobId).catch(() => 'offline')) === 'ok';
        const p = usePlayer.getState();
        if (stopped || p.trackId !== id || p.playing) return;
        if (ok && fresh) retryStems(fresh);
        else again();
      }, [3000, 10000, 30000][tries.current]);
    };
    let stopped = false;
    again();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [broken, playing, id]);

  if (!track) {
    return (
      <PullScreen pull={pull} style={styles.center}>
        <Text style={type.title}>{tr('Трек не найден')}</Text>
        <PillButton label={tr('На главную')} onPress={pull.close} />
      </PullScreen>
    );
  }

  // A small phone (iPhone SE): lower lanes, no lanes heading, and the cover takes only what is left.
  const low = windowH < 740;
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
      Alert.alert(tr('Не получилось разделить'), (e as Error).message);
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

  return (
    <PullScreen pull={pull}>
    <Backdrop uri={coverUri(track)} seed={track.id} />
    <SafeAreaView edges={['left', 'right']} style={{ flex: 1 }}>
      <View style={[styles.content, { paddingTop: topInset }]}>
        {/* Everything above the lanes can be pulled down to fold the screen into the mini-player. */}
        <PullStrip pull={pull} style={{ flex: 1 }}>
        <Grabber label={tr('Свернуть в мини-плеер')} onClose={pull.close} />
        {/* Three equal buttons, so the bar is even under the centred grabber. */}
        <View style={styles.top}>
          <TopButton
            label={tr('Записать')}
            a11y={tr('Записать куплет на этот бит')}
            Icon={Mic}
            disabled={track.status !== 'done'}
            onPress={() => router.push({ pathname: '/studio/[id]', params: { id: track.id } })}
          />
          <TopButton
            label={tr('На Сцену')}
            a11y={tr('Выложить на Сцену')}
            Icon={Send}
            disabled={track.status !== 'done'}
            onPress={() => router.push({ pathname: '/publish/[id]', params: { id: track.id } })}
          />
          <SaveButton track={track} render={(p) => <TopButton {...p} Icon={Download} />} />
        </View>
        <View
          style={[styles.recordArea, low && { minHeight: 0 }]}
          onLayout={(e) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        >
          {area.h >= (low ? 56 : 1) && (
            <SwipeTrack onNext={skipNext} onPrev={skipPrev}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isPlaying ? tr('Пауза') : tr('Играть')}
              accessibilityHint={tr('Смахни влево или вправо, чтобы переключить трек')}
              onPress={toggle}
            >
              <TrackArt
                width={area.w}
                height={Math.max(low ? 52 : 96, Math.min(300, area.h - 4))}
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
              accessibilityLabel={track.liked ? tr('Убрать из понравившихся') : tr('Нравится')}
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
              accessibilityLabel={tr('{title}. Изменить название и обложку', { title: track.title })}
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
              accessibilityLabel={tr('Изменить название и обложку')}
              onPress={() => setInfo(true)}
              hitSlop={10}
            >
              <Pencil size={20} color={studio.textSecondary} />
            </Pressable>
          </View>
            {/* Thin round outlines, one style for tempo, key and Camelot; the time is plain text. */}
            <View style={styles.meta}>
              {[bpmNow ? `${bpmNow} BPM` : null, keyNow, cam].filter(Boolean).map((x) => (
                <View key={x} style={styles.metaBox}>
                  <Text style={styles.metaText}>{x}</Text>
                </View>
              ))}
              <Text style={[styles.metaText, { color: studio.textSecondary, marginLeft: 4 }]}>
                <PlayedTime live={isLoaded} />
                {` / ${formatTime(track.duration ?? duration)}`}
              </Text>
            </View>
          {noStems ? (
            <Notice
              short={low}
              title={track.demo ? tr('Трек ещё не разделён') : problem === 'offline' ? tr('Нет связи с сервером') : tr('Ошибка загрузки')}
              text={
                track.demo
                  ? tr('Сейчас играет оригинал.')
                  : problem === 'offline'
                    ? tr('Проверь интернет и повтори попытку.')
                    : problem === 'stems'
                      ? tr('Повтори попытку, пока играет оригинал.')
                      : tr('Загрузи трек заново, пока играет оригинал.')
              }
              action={track.demo ? tr('Разделить') : problem === 'gone' ? tr('Загрузить') : tr('Повторить')}
              busy={splitting}
              onPress={() => (track.demo || problem === 'gone' ? void splitAgain() : retryStems(track))}
            />
          ) : isLoaded && stemsPending ? (
            // The original plays while the four stems download, so a mode cannot take the voice out yet.
            <Text accessibilityLiveRegion="polite" style={[type.caption, { fontSize: 13, marginTop: 8 }]}>
              {tr('Загружаю дорожки…')}
            </Text>
          ) : null}
        </View>

        </PullStrip>

        {/* Mode chips: plain text pills in a scrolling row. «Свой микс» opens the console. */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginTop: 10, marginHorizontal: -GUTTER, flexGrow: 0 }}
          contentContainerStyle={{ paddingHorizontal: GUTTER, gap: 8 }}
        >
          {PRESETS.map((p) => (
            <Chip key={p.id} label={p.label} on={track.preset === p.id} onPress={() => setPreset(track.id, p.id)} />
          ))}
          <Chip
            label={tr('Свой микс')}
            on={track.preset === null}
            onPress={() => router.push({ pathname: '/mixer/[id]', params: { id: track.id } })}
          />
        </ScrollView>

        <View style={styles.transport}>
          <ShuffleButton />
          <IconButton label={isPlaying ? tr('Пауза') : tr('Играть')} filled onPress={toggle}>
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
          {low ? null : <SectionLabel>{tr('Дорожки')}</SectionLabel>}
          {STEM_ORDER.map((s) => {
            const muted = track.muted.includes(s);
            const soloed = track.solo.includes(s);
            const silent = mix[s] === 0;
            const level = track.mix[s];
            return (
              <View key={s} style={[styles.stemRow, low && { height: 37 }]}>
                <Text
                  numberOfLines={1}
                  style={[type.tab, { width: 84, fontSize: 14, letterSpacing: 0, color: silent ? studio.textMuted : stem[s] }]}
                >
                  {STEM_LABEL[s]}
                </Text>
                <Fader
                  seed={`${track.id}-${s}`}
                  accessibilityLabel={tr('Громкость: {0}', { 0: STEM_LABEL[s] })}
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
                  a11y={`${muted ? tr('Включить') : tr('Заглушить')} ${STEM_LABEL[s]}`}
                  onPress={() => toggleMute(track.id, s)}
                />
                <MS label="S" on={soloed} a11y={tr('Соло {0}', { 0: STEM_LABEL[s] })} onPress={() => toggleSolo(track.id, s)} />
              </View>
            );
          })}
        </View>
      </View>

      {/* White island like the dock under the tabs (2026-12-24 reference). */}
      <DockPanel>
        {/* No flex: 1 here: inside an auto-height island it collapsed the row to zero height (v0.7 bug). */}
        <View accessibilityRole="toolbar" style={[dockCard, { flexDirection: 'row', paddingVertical: 9, paddingHorizontal: 4 }]}>
          {/* «Пульт» leads the island, filled white so it reads as the main tool. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr('Пульт')}
            accessibilityHint={tr('Открывает микшерный пульт: фейдеры, эквалайзер, панорама')}
            onPress={() => router.push({ pathname: '/mixer/[id]', params: { id: track.id } })}
            style={styles.tool}
          >
            <View style={[styles.toolIcon, { backgroundColor: dock.ink, borderColor: dock.ink }]}>
              <SlidersVertical size={18} color={dock.onInk} />
            </View>
            <Text style={[type.caption, { fontSize: 10, color: dock.textPrimary, fontWeight: '600' }]}>{tr('Пульт')}</Text>
          </Pressable>
          {(
            [
              { id: 'tempo', glyph: `${tools.tempo}×`, cap: tr('Темп'), on: tools.tempo !== 1 },
              { id: 'key', glyph: signed(tools.key), cap: tr('Тон'), on: tools.key !== 0 },
              { id: 'loop', glyph: tools.loop ? LOOPS[tools.loop].split(' ')[0] : 'A–B', cap: tr('Луп'), on: tools.loop > 0 },
              { id: 'metro', glyph: '♩', cap: tr('Клик'), on: tools.metro },
              { id: 'fx', glyph: 'FX', cap: tr('Эффекты'), on: tools.fx.reverb > 0 || tools.fx.echo > 0 || tools.fx.filter !== 0.5 },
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
            accessibilityLabel={tr('Эквалайзер')}
            accessibilityHint={tr('10 полос на весь микс, живой спектр и пресеты')}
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
    </PullScreen>
  );
}

/** One of the equal buttons in the top bar. */
function TopButton({ label, a11y, Icon, disabled, onPress }: {
  label: string;
  a11y: string;
  Icon: LucideIcon;
  disabled?: boolean;
  onPress: () => void;
}) {
  // Three in a row: on a narrow phone the words need the room more than the air around them.
  const narrow = useWindowDimensions().width < 390;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.topBtn, narrow && { paddingHorizontal: 4, gap: 4 }, disabled && { opacity: 0.4 }, pressed && { opacity: 0.7 }]}
    >
      <Icon size={narrow ? 14 : 15} color={studio.textStrong} strokeWidth={2.1} />
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.topText, narrow && { fontSize: 12.5 }]}>
        {label}
      </Text>
    </Pressable>
  );
}

/** A quiet note with one way out, in the app's own colours: never a red card (user, 2026-12-25). */
function Notice({ title, text, short, action, busy, onPress }: {
  /** The title alone, where the screen is low. */
  short?: boolean;
  title: string;
  text: string;
  action: string;
  busy: boolean;
  onPress: () => void;
}) {
  return (
    <View accessibilityLiveRegion="polite" style={styles.notice}>
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={styles.noticeTitle}>{title}</Text>
        {short ? null : <Text style={[type.caption, { fontSize: 13 }]}>{text}</Text>}
      </View>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={onPress}
        style={({ pressed }) => [styles.noticeBtn, (busy || pressed) && { opacity: 0.6 }]}
      >
        <Text style={styles.noticeBtnText}>{busy ? tr('Отправляю…') : action}</Text>
      </Pressable>
    </View>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: on }}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, on && styles.chipOn, pressed && { opacity: 0.8 }]}
    >
      <Text numberOfLines={1} style={[styles.chipText, { color: on ? studio.onPrimary : studio.textPrimary }]}>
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

const styles = themed(() => StyleSheet.create({
  notice: {
    alignSelf: 'stretch',
    marginTop: 10,
    paddingVertical: 10,
    paddingLeft: 16,
    paddingRight: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: DOCK_CARD_RADIUS,
    backgroundColor: studio.glass,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: studio.glassEdge,
  },
  noticeTitle: { ...font.semibold, fontSize: 15, color: studio.textStrong },
  noticeBtn: { height: 38, paddingHorizontal: 16, borderRadius: 19, backgroundColor: studio.primary, justifyContent: 'center' },
  noticeBtnText: { ...font.semibold, fontSize: 14, color: studio.onPrimary },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing[4] },
  top: { flexDirection: 'row', gap: spacing[2], marginTop: spacing[1], marginBottom: spacing[3] },
  topBtn: {
    flex: 1,
    height: 42,
    borderRadius: 21,
    paddingHorizontal: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: tint(0.12),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: studio.outline,
  },
  topText: { ...font.semibold, fontSize: 13.5, letterSpacing: -0.3, color: studio.textStrong, flexShrink: 1 },
  content: { flex: 1, paddingHorizontal: GUTTER, paddingBottom: spacing[2] },
  recordArea: { flex: 1, minHeight: 96, alignItems: 'center', justifyContent: 'center' },
  transport: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], marginTop: spacing[2] },
  stemRow: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 42 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'center', marginTop: 4 },
  metaBox: { height: 26, borderRadius: 13, borderWidth: 1, borderColor: studio.outline, paddingHorizontal: 11, justifyContent: 'center' },
  metaText: { ...font.bold, fontSize: 13, letterSpacing: 0, color: studio.textPrimary, fontVariant: ['tabular-nums'] },
  chip: {
    height: 34,
    justifyContent: 'center',
    paddingHorizontal: 15,
    borderRadius: 17,
    backgroundColor: studio.glass,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: studio.glassEdge,
  },
  chipOn: { backgroundColor: studio.primary, borderColor: studio.primary },
  chipText: { ...font.semibold, fontSize: 15, letterSpacing: -0.2 },
  ms: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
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
}));
