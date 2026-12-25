// The player (2026-12-25, user: «изначально у нас будет просто плеер… заходишь, тебе вылазит вот как
// на обычном Spotify, но там есть кнопочка эквалайзера и разделение трека»). Every track opens here
// first: a big cover on the cover's own colour, the name, a seek line, the usual controls. Under them
// two things of ours: the equalizer and «Разделить на дорожки». Splitting starts only from that button;
// once a track is split the same button opens its stems screen (modes, faders, record, publish).
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { Heart, ListMusic, MonitorSpeaker, MoreHorizontal, Pause, Play, Share2, SkipBack, SkipForward, SlidersHorizontal } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DOCK_CARD_RADIUS } from '@/components/DockPanel';
import { DotMask } from '@/components/DotMask';
import { Grabber } from '@/components/Grabber';
import { RepeatButton, ShuffleButton } from '@/components/PlayModeButtons';
import { DevicesSheet, MoreSheet, QueueSheet } from '@/components/PlayerSheets';
import { SeekBar } from '@/components/SeekBar';
import { SwipeTrack } from '@/components/SwipeTrack';
import { TrackInfoSheet } from '@/components/TrackInfoSheet';
import { PullScreen, PullStrip, usePull } from '@/components/pull';
import { useTopInset } from '@/components/useTopInset';
import { PillButton } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { eqActive, eqOf } from '@/lib/eq';
import { coverUri } from '@/lib/files';
import { formatTime, load, play, seek, skipNext, skipPrev, toggle, usePlayer } from '@/lib/player';
import { presetById } from '@/lib/presets';
import { isSplit, toolsOf, useStore, type Track } from '@/lib/store';
import { splitFromPlayer } from '@/lib/upload';
import { addToQueue } from '@/lib/upNext';
import { font, GUTTER, spacing, studio, type } from '@/theme';
import { tr, trServer } from '@/lib/i18n';

/** The seek line and the two times, on their own subscription to the player's position. */
function Progress({ track, live }: { track: Track; live: boolean }) {
  const position = usePlayer((p) => p.position);
  const playerDuration = usePlayer((p) => p.duration);
  const duration = (live ? playerDuration : 0) || track.duration || 0;
  const [dragAt, setDragAt] = useState<number | null>(null);
  const at = dragAt ?? (live ? position : 0);
  return (
    <View style={{ alignSelf: 'stretch' }}>
      <SeekBar
        line
        accessibilityLabel={tr('Перемотка')}
        seed={track.id}
        value={duration > 0 ? Math.min(1, (live ? position : 0) / duration) : 0}
        onLive={(v) => setDragAt(v * duration)}
        onChange={(v) => {
          if (!live) load(track);
          seek(v * duration);
          setDragAt(null);
        }}
      />
      <View style={styles.times}>
        <Text style={type.mono}>{formatTime(at)}</Text>
        <Text style={type.mono}>{formatTime(duration)}</Text>
      </View>
    </View>
  );
}

export default function PlayerScreen() {
  const { id, autoplay } = useLocalSearchParams<{ id: string; autoplay?: string }>();
  const track = useStore((s) => s.tracks.find((t) => t.id === id));
  const updateTrack = useStore((s) => s.updateTrack);
  const author = useAuth((s) => s.profile?.username ?? null);
  const trackId = usePlayer((p) => p.trackId);
  const playing = usePlayer((p) => p.playing);
  const loading = usePlayer((p) => p.loading);
  const insets = useSafeAreaInsets();
  const topInset = useTopInset();
  const { width, height } = useWindowDimensions();
  const pull = usePull();
  const [edit, setEdit] = useState(false);
  const [asking, setAsking] = useState(false);
  const [sheet, setSheet] = useState<'more' | 'queue' | 'devices' | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 1800);
    return () => clearTimeout(t);
  }, [toast]);

  // Follow the player when it moves on (end of track, swipe on the cover, lock screen, headphones).
  useEffect(
    () =>
      usePlayer.subscribe((s, prev) => {
        if (prev.trackId === id && s.trackId && s.trackId !== id) {
          usePlayer.setState({ advancedTo: null });
          router.setParams({ id: s.trackId, autoplay: undefined });
        }
      }),
    [id],
  );

  // Opening a track loads it; from the library or right after adding it, it also starts playing.
  useEffect(() => {
    if (!track || track.status !== 'done') return;
    load(track);
    if (autoplay === '1') void play();
  }, [track?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!track) {
    return (
      <PullScreen pull={pull} style={styles.center}>
        <Text style={type.title}>{tr('Трек не найден')}</Text>
        <PillButton label={tr('В Медиатеку')} onPress={() => router.replace('/library')} />
      </PullScreen>
    );
  }

  const live = trackId === track.id;
  const isPlaying = live && playing;
  const cover = coverUri(track);
  const split = isSplit(track);
  const splitting = track.status === 'queued' || track.status === 'running';
  const eqOn = eqActive(eqOf(toolsOf(track).eq));
  // The art fills the width like Spotify's, but leaves room for everything under it on small phones.
  const art = Math.round(Math.min(width - GUTTER * 2, height - insets.top - insets.bottom - 430, 380));
  const subtitle = split
    ? (track.preset && presetById(track.preset)?.label) || tr('Свой микс')
    : (author ?? tr('Мой трек'));

  const onPlay = () => {
    if (!live) {
      load(track);
      void play();
    } else toggle();
  };

  const onSplit = async () => {
    if (split) return router.push({ pathname: '/track/[id]', params: { id: track.id } });
    if (splitting) return router.push({ pathname: '/processing/[id]', params: { id: track.id } });
    setAsking(true);
    try {
      await splitFromPlayer(track);
    } finally {
      setAsking(false);
    }
  };

  const splitLabel = split
    ? tr('Дорожки и запись')
    : splitting
      ? tr('Делится · {0}%', { 0: Math.round(track.progress * 100) })
      : asking
        ? tr('Проверяю сервер…')
        : tr('Разделить на дорожки');

  return (
    <PullScreen pull={pull}>
      {/* The screen takes the cover's colour, like the home carousel: the cover blurred under a veil. */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {cover ? (
          <Image source={{ uri: cover }} blurRadius={60} contentFit="cover" style={[StyleSheet.absoluteFill, { opacity: 0.7 }]} />
        ) : null}
        <LinearGradient
          colors={['rgba(10,10,10,0.35)', 'rgba(10,10,10,0.6)', 'rgba(10,10,10,0.96)']}
          locations={[0, 0.45, 1]}
          style={StyleSheet.absoluteFill}
        />
      </View>

      {/* Pull this strip (or the cover) down, or tap the bar, to fold into the mini-player. */}
      <PullStrip pull={pull} style={{ paddingTop: topInset + 4 }}>
        <Grabber label={tr('Свернуть в мини-плеер')} onClose={pull.close} />
        <View style={styles.topRow}>
          <View style={{ width: 44 }} />
          <Text style={styles.from}>{tr('Медиатека')}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr('Ещё: поделиться, очередь, название')}
            onPress={() => setSheet('more')}
            hitSlop={10}
            style={styles.more}
          >
            <MoreHorizontal size={24} color={studio.textStrong} />
          </Pressable>
        </View>
      </PullStrip>

      <View style={[styles.body, { paddingBottom: Math.max(insets.bottom, spacing[4]) }]}>
        <PullStrip pull={pull} style={{ alignSelf: 'stretch', alignItems: 'center' }}>
          <SwipeTrack onNext={skipNext} onPrev={skipPrev}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isPlaying ? tr('Пауза') : tr('Играть')}
              accessibilityHint={tr('Смахни влево или вправо, чтобы переключить трек')}
              onPress={onPlay}
              style={[styles.art, { width: art, height: art }]}
            >
              {cover ? (
                <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
              ) : (
                // The dot lattice fills the whole rounded square (no square inside a square); the mask
                // itself sits well inside it, so the corners cut only background dots.
                <DotMask width={art} height={art} playing={isPlaying && !loading} bpm={track.bpm} beatBpm={track.bpm} beatOffset={track.beatOffset} />
              )}
            </Pressable>
          </SwipeTrack>
        </PullStrip>

        <View style={styles.titleRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr('{title}. Изменить название и обложку', { title: track.title })}
            onPress={() => setEdit(true)}
            style={{ flex: 1, minWidth: 0, gap: 2 }}
          >
            <Text numberOfLines={1} style={styles.title}>
              {track.title}
            </Text>
            <Text numberOfLines={1} style={styles.sub}>
              {subtitle}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={track.liked ? tr('Убрать из понравившихся') : tr('Нравится')}
            onPress={() => updateTrack(track.id, { liked: !track.liked })}
            hitSlop={12}
          >
            <Heart size={26} color={studio.textPrimary} fill={track.liked ? studio.textPrimary : 'transparent'} />
          </Pressable>
        </View>

        <Progress track={track} live={live} />

        <View style={styles.controls}>
          <ShuffleButton size={22} />
          <Pressable accessibilityRole="button" accessibilityLabel={tr('Предыдущий')} onPress={skipPrev} hitSlop={12}>
            <SkipBack size={32} color={studio.textPrimary} fill={studio.textPrimary} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isPlaying ? tr('Пауза') : tr('Играть')}
            onPress={onPlay}
            style={({ pressed }) => [styles.play, { transform: [{ scale: pressed ? 0.94 : 1 }] }]}
          >
            {isPlaying ? (
              <Pause size={30} color={studio.onPrimary} fill={studio.onPrimary} />
            ) : (
              <Play size={30} color={studio.onPrimary} fill={studio.onPrimary} style={{ marginLeft: 3 }} />
            )}
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={tr('Следующий')} onPress={skipNext} hitSlop={12}>
            <SkipForward size={32} color={studio.textPrimary} fill={studio.textPrimary} />
          </Pressable>
          <RepeatButton size={22} />
        </View>

        {/* Small buttons like Spotify's bottom row: devices and the equalizer on the left, share and
            the queue on the right; then our big one, the split (or the stems once split). */}
        <View style={{ gap: spacing[3], alignSelf: 'stretch' }}>
          <View style={styles.smallRow}>
            <SmallButton label={tr('Устройства: этот телефон, Bluetooth и AirPlay')} onPress={() => setSheet('devices')}>
              <MonitorSpeaker size={21} color={studio.textStrong} />
            </SmallButton>
            <SmallButton
              label={tr('Эквалайзер')}
              on={eqOn}
              onPress={() => router.push({ pathname: '/eq/[id]', params: { id: track.id } })}
            >
              <SlidersHorizontal size={20} color={eqOn ? studio.onPrimary : studio.textStrong} />
            </SmallButton>
            <View style={{ flex: 1 }} />
            <SmallButton label={tr('Поделиться')} onPress={() => router.push({ pathname: '/share/[id]', params: { id: track.id } })}>
              <Share2 size={20} color={studio.textStrong} />
            </SmallButton>
            <SmallButton label={tr('Очередь')} onPress={() => setSheet('queue')}>
              <ListMusic size={21} color={studio.textStrong} />
            </SmallButton>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={splitLabel}
            accessibilityHint={
              split
                ? tr('Режимы, громкость дорожек, запись голоса и Сцена')
                : tr('Разделит трек на голос, ударные, бас и остальное')
            }
            disabled={asking}
            onPress={onSplit}
            style={({ pressed }) => [styles.main, { opacity: asking ? 0.6 : pressed ? 0.85 : 1 }]}
          >
            <Text numberOfLines={1} style={styles.mainText}>
              {splitLabel}
            </Text>
          </Pressable>
          {track.splitError && !splitting ? (
            <Text accessibilityRole="alert" style={styles.note}>
              {trServer(track.splitError)}
            </Text>
          ) : null}
        </View>
      </View>

      {toast ? (
        <View pointerEvents="none" style={[styles.toast, { top: topInset + 56 }]}>
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      ) : null}
      <MoreSheet
        visible={sheet === 'more'}
        onClose={() => setSheet(null)}
        onShare={() => router.push({ pathname: '/share/[id]', params: { id: track.id } })}
        onAddToQueue={() => {
          addToQueue(track.id);
          setToast(tr('Добавлено в очередь'));
        }}
        onQueue={() => setSheet('queue')}
        onEdit={() => setEdit(true)}
      />
      <QueueSheet visible={sheet === 'queue'} onClose={() => setSheet(null)} />
      <DevicesSheet visible={sheet === 'devices'} onClose={() => setSheet(null)} />
      {edit && <TrackInfoSheet track={track} visible onClose={() => setEdit(false)} />}
    </PullScreen>
  );
}

/** Round icon button, bright (user, 2026-12-25: «не тусклые»): a light fill and a full-white icon. */
function SmallButton({
  label,
  on,
  onPress,
  children,
}: {
  label: string;
  on?: boolean;
  onPress: () => void;
  children: React.ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={on === undefined ? undefined : { selected: on }}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.round, on && styles.roundOn, { opacity: pressed ? 0.75 : 1 }]}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing[4], backgroundColor: studio.backgroundBody },
  from: { ...font.semibold, fontSize: 14, color: studio.textStrong, textAlign: 'center' },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: GUTTER - 8 },
  more: { width: 44, height: 36, alignItems: 'center', justifyContent: 'center' },
  smallRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    paddingHorizontal: 16,
    height: 38,
    borderRadius: 19,
    justifyContent: 'center',
    backgroundColor: studio.primary,
  },
  toastText: { ...font.semibold, fontSize: 14, color: studio.onPrimary },
  body: { flex: 1, paddingHorizontal: GUTTER, alignItems: 'center', justifyContent: 'space-evenly' },
  art: {
    borderRadius: DOCK_CARD_RADIUS,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: studio.panelRaised,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], alignSelf: 'stretch' },
  title: { ...font.heading, fontSize: 24, lineHeight: 29, letterSpacing: -0.5, color: studio.textStrong },
  sub: { ...font.regular, fontSize: 15, color: studio.textSecondary },
  times: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', alignSelf: 'stretch' },
  play: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: studio.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  main: {
    alignSelf: 'stretch',
    height: 50,
    borderRadius: 25,
    backgroundColor: studio.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing[4],
  },
  mainText: { ...font.headingSemi, fontSize: 16, letterSpacing: -0.2, color: studio.onPrimary },
  round: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(237,235,230,0.3)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(247,245,240,0.45)',
  },
  roundOn: { backgroundColor: studio.primary, borderColor: studio.primary },
  note: { ...font.regular, fontSize: 13, lineHeight: 18, color: studio.textSecondary, textAlign: 'center' },
});
