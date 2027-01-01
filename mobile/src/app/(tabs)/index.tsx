// Создать: the home screen (2026-12-24 reference). A 3D carousel of the user's tracks, the centred
// cover big and its neighbours turned away to the sides, the screen tinted by the centred cover.
// On top a «Недавнее» pill opens the dark «Недавно слушали» panel; under the cover the title and one
// «Микс» button that opens the track's mixer. The last card of the carousel is «Новый трек»
// (audio or video file, as before). The glass mini-player and tab bar float below.
import { Image } from 'expo-image';
import { router, useIsFocused } from 'expo-router';
import { ChevronDown, Pause, Play, Plus, Radio, SlidersHorizontal } from 'lucide-react-native';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ProfileButton } from '@/components/AppHeader';
import { Backdrop } from '@/components/Backdrop';
import { CoverDisc } from '@/components/CoverDisc';
import { RecentPanel, useRecentPanel } from '@/components/RecentPanel';
import { BOTTOM_SPACE } from '@/components/TabBar';
import { LiquidGlass } from '@/components/LiquidGlass';
import { DotMask } from '@/components/DotMask';
import { coverUri } from '@/lib/files';
import { choose, load, pause, play, toggle, usePlayer } from '@/lib/player';
import { pauseScene, useScenePlayer } from '@/lib/scenePlayer';
import { presetById } from '@/lib/presets';
import { isSplit, recentTracks, useStore, type Track } from '@/lib/store';
import { pickAndImport } from '@/lib/upload';
import { font, spacing, studio, themed, isLight } from '@/theme';
import { tr } from '@/lib/i18n';

const NEW = '__new__';

/** Where a tap on a track leads: the player (split or not), its progress while it is being split. */
export function openTrack(t: Track) {
  if (t.status === 'done') router.push({ pathname: '/player/[id]', params: { id: t.id } });
  else router.push({ pathname: '/processing/[id]', params: { id: t.id } });
}

export function trackSubtitle(t: Track) {
  if (t.status === 'failed') return tr('Не удалось обработать');
  if (t.status !== 'done') return tr('Делится · {0}%', { 0: Math.round(t.progress * 100) });
  if (t.demo || t.plain) return tr('Трек');
  return (t.preset && presetById(t.preset)?.label) || tr('Свой микс');
}

export default function CreateScreen() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const tracks = useStore((s) => s.tracks);
  const items = useMemo(() => [...tracks.map((t) => t.id), NEW], [tracks]);
  const nowId = useStore((s) => s.nowPlayingId);
  const [start] = useState(() => Math.max(0, items.indexOf(nowId ?? '')));
  const [index, setIndex] = useState(start);
  const lastHeard = useStore((s) => recentTracks(s.tracks, s.heard, 1)[0]);
  const recent = useRecentPanel();
  const { makeGesture } = recent;
  const pullDown = useMemo(() => makeGesture('down'), [makeGesture]);
  const scroller = useRef<Animated.ScrollView>(null);

  // Cover size: big, but the title and the button must fit above the dock on small phones too.
  const room = height - insets.top - BOTTOM_SPACE - 56 - 150;
  const cover = Math.round(Math.min(width * 0.66, room, 340));
  const item = cover + 8;
  const side = (width - item) / 2;

  const x = useSharedValue(start * item);
  const last = useSharedValue(start);
  // Flipping to another cover stops what played; once the carousel rests, the mini-player holds the new
  // track and waits for Play (user, 2026-12-25). When the player itself went on to another track, the
  // carousel follows it, and nothing is stopped on the way.
  const follow = useRef<number | null>(null);
  const chosen = useRef<string | null>(nowId);
  const rest = useRef<ReturnType<typeof setTimeout> | null>(null);
  const live = useRef({ items, byId: new Map<string, Track>() });
  const centred = useCallback((i: number) => {
    setIndex(i);
    if (rest.current) clearTimeout(rest.current);
    if (follow.current !== null) {
      if (i === follow.current) follow.current = null;
      return;
    }
    if (usePlayer.getState().playing) pause();
    if (useScenePlayer.getState().playing) pauseScene();
    rest.current = setTimeout(() => {
      const t = live.current.byId.get(live.current.items[i]);
      const shown = useStore.getState().nowPlayingId || useScenePlayer.getState().post;
      if (t?.status !== 'done' || !shown) return;
      chosen.current = t.id;
      choose(t);
    }, 350);
  }, []);
  useEffect(() => () => void (rest.current && clearTimeout(rest.current)), []);
  const onScroll = useAnimatedScrollHandler((e) => {
    x.set(e.contentOffset.x);
    const i = Math.round(e.contentOffset.x / item);
    if (i !== last.get()) {
      last.set(i);
      scheduleOnRN(centred, i);
    }
  });

  const go = useCallback(
    (i: number) => scroller.current?.scrollTo({ x: i * item, animated: true }),
    [item],
  );
  useEffect(() => {
    if (nowId === chosen.current) return;
    chosen.current = nowId;
    const i = nowId ? live.current.items.indexOf(nowId) : -1;
    if (i < 0 || i === last.get()) return;
    follow.current = i;
    go(i);
  }, [nowId, go, last]);

  const safe = Math.max(0, Math.min(index, items.length - 1));
  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const current = byId.get(items[safe]) ?? null;
  const uri = current ? coverUri(current) : null;

  // Stable, so a swipe does not redraw every card each time the centre changes.
  const at = useRef({ safe, items, byId });
  useLayoutEffect(() => {
    const was = at.current;
    at.current = { safe, items, byId };
    live.current = { items, byId };
    if (was.items === items) return;
    // A track came or went: the cover in the centre stays there, whatever its new place, and nothing
    // that plays is touched. From the «Новый трек» card the carousel goes to the track just added.
    const centre = was.items[was.safe];
    const added = centre === NEW && items.length > was.items.length;
    const i = added ? 0 : items.indexOf(centre);
    if (i < 0 || (i === was.safe && !added)) return;
    if (added) {
      if (was.safe === 0) return;
      follow.current = 0;
      return go(0);
    }
    if (rest.current) clearTimeout(rest.current);
    last.set(i);
    x.set(i * item);
    setIndex(i);
    scroller.current?.scrollTo({ x: i * item, animated: false });
  }, [safe, items, byId, item, go, last, x]);
  const press = useCallback(
    (i: number) => {
      const { safe: centre, items: ids, byId: map } = at.current;
      if (i !== centre) return go(i);
      if (ids[i] === NEW) return void pickAndImport();
      const t = map.get(ids[i]);
      if (t) openTrack(t);
    },
    [go],
  );

  return (
    <View style={styles.root}>
      {/* The screen takes the centred cover's colour, or the track's own dark one without a cover. */}
      <Backdrop uri={uri} seed={current?.id ?? null} />

      {/* Pull the top of the screen down (or tap the pill) for «Недавно слушали». */}
      <GestureDetector gesture={pullDown}>
      <View collapsable={false} style={[styles.top, { paddingTop: insets.top + spacing[2] }]}>
        <View style={styles.side} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tr('Недавнее')}
          accessibilityHint={tr('Открывает список недавно слушанных треков')}
          onPress={recent.show}
          disabled={tracks.length === 0}
          style={({ pressed }) => [styles.pill, pressed && styles.pressed, tracks.length === 0 && { opacity: 0.5 }]}
        >
          <LiquidGlass light radius={20} style={StyleSheet.absoluteFill} />
          {lastHeard ? (
            <CoverDisc size={24} uri={coverUri(lastHeard)} style={styles.pillCover} />
          ) : null}
          <Text style={styles.pillText}>{tr('Недавнее')}</Text>
          <ChevronDown size={16} color={studio.textSecondary} strokeWidth={2.2} />
        </Pressable>
        <View style={[styles.side, { alignItems: 'flex-end' }]}>
          <ProfileButton />
        </View>
      </View>
      </GestureDetector>

      <View style={styles.stage}>
        <Animated.ScrollView
          ref={scroller}
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={item}
          decelerationRate="fast"
          disableIntervalMomentum
          onScroll={onScroll}
          onScrollBeginDrag={() => {
            follow.current = null;
          }}
          // The offset prop alone is not honoured everywhere before the cards are laid out.
          onLayout={() => {
            if (start > 0 && last.get() === start) scroller.current?.scrollTo({ x: start * item, animated: false });
          }}
          contentOffset={{ x: start * item, y: 0 }}
          scrollEventThrottle={16}
          contentContainerStyle={{ paddingHorizontal: side, alignItems: 'center' }}
          style={{ flexGrow: 0, height: cover + 40 }}
        >
          {items.map((id, i) => (
            <CarouselCard
              key={id}
              i={i}
              x={x}
              item={item}
              cover={cover}
              track={byId.get(id) ?? null}
              // Only the cards in sight draw their art: a hundred dot masks would choke the swipe.
              near={Math.abs(i - safe) <= 2}
              onPress={press}
            />
          ))}
        </Animated.ScrollView>

        <View style={styles.caption}>
          <Text numberOfLines={1} style={styles.title}>
            {current ? current.title : tracks.length ? tr('Новый трек') : tr('Твой первый бит')}
          </Text>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.sub}>
            {current ? trackSubtitle(current) : tr('Песня или видео · MP3, M4A, WAV, MP4, MOV')}
          </Text>
        </View>

        <View style={styles.actions}>
          {current ? (
            <>
              <PlayButton track={current} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  isSplit(current) ? tr('Микс: открыть дорожки трека') : current.status === 'done' ? tr('Открыть плеер') : tr('Открыть прогресс')
                }
                onPress={() =>
                  isSplit(current) ? router.push({ pathname: '/track/[id]', params: { id: current.id } }) : openTrack(current)
                }
                // Icon only (user, 2026-12-29: «слово микс убери, просто оставь эту картинку»): a paper
                // circle the size of its neighbours; the screen reader still hears what it opens.
                style={({ pressed }) => [styles.round, styles.mixRound, pressed && styles.pressed]}
              >
                <Radio size={21} color={studio.onPrimary} strokeWidth={2.2} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={tr('Эквалайзер')}
                // The sliders read as an equalizer (user, 2026-12-25); the old hidden «Студия» tab it
                // pointed at never opened. Works for any track, split or not: EQ is on the whole mix.
                onPress={() => router.push({ pathname: '/eq/[id]', params: { id: current.id } })}
                style={({ pressed }) => [styles.round, pressed && styles.pressed]}
              >
                <LiquidGlass light interactive radius={23} style={StyleSheet.absoluteFill} />
                <SlidersHorizontal size={19} color={studio.textPrimary} strokeWidth={2} />
              </Pressable>
            </>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={tr('Выбрать песню или видео')}
              onPress={() => void pickAndImport()}
              style={({ pressed }) => [styles.mix, styles.mixWide, pressed && styles.pressed]}
            >
              <Plus size={19} color={studio.onPrimary} strokeWidth={2.4} />
              <Text style={styles.mixText}>{tr('Выбрать песню')}</Text>
            </Pressable>
          )}
        </View>
      </View>

      <RecentPanel
        panel={recent}
        behind={current ? <Backdrop still uri={uri} seed={current.id} /> : null}
        onPick={(t) => {
          const i = items.indexOf(t.id);
          if (i >= 0) go(i);
        }}
      />
    </View>
  );
}

/** Play / pause of the centred track, without leaving the screen. */
function PlayButton({ track }: { track: Track }) {
  const loaded = usePlayer((s) => s.trackId === track.id);
  const playing = usePlayer((s) => s.playing && s.trackId === track.id);
  const ready = track.status === 'done';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={playing ? tr('Пауза') : tr('Слушать')}
      disabled={!ready}
      onPress={() => {
        if (loaded) toggle();
        else {
          load(track);
          void play();
        }
      }}
      style={({ pressed }) => [styles.round, !ready && { opacity: 0.4 }, pressed && styles.pressed]}
    >
      <LiquidGlass light interactive radius={23} style={StyleSheet.absoluteFill} />
      {playing ? (
        <Pause size={18} color={studio.textPrimary} fill={studio.textPrimary} />
      ) : (
        <Play size={18} color={studio.textPrimary} fill={studio.textPrimary} style={{ marginLeft: 2 }} />
      )}
    </Pressable>
  );
}

/**
 * One card of the carousel. Its distance from the centre (in cards) turns it away like a page of a
 * drum, shrinks it and dims it; transforms and opacity only (never layout props, see reveal.ts).
 */
const CarouselCard = memo(function CarouselCard({
  i,
  x,
  item,
  cover,
  track,
  near,
  onPress,
}: {
  i: number;
  x: SharedValue<number>;
  item: number;
  cover: number;
  track: Track | null;
  near: boolean;
  onPress: (i: number) => void;
}) {
  const style = useAnimatedStyle(() => {
    const d = (x.value - i * item) / item; // < 0: card is right of centre
    return {
      opacity: interpolate(Math.abs(d), [0, 1, 2.2], [1, 0.75, 0], 'clamp'),
      transform: [
        { perspective: 900 },
        { translateX: interpolate(d, [-2, -1, 0, 1, 2], [-item * 0.5, -item * 0.18, 0, item * 0.18, item * 0.5], 'clamp') },
        { rotateY: `${interpolate(d, [-1.5, 0, 1.5], [-62, 0, 62], 'clamp')}deg` },
        { scale: interpolate(Math.abs(d), [0, 1], [1, 0.84], 'clamp') },
      ],
    };
  });
  return (
    <Animated.View style={[{ width: item, alignItems: 'center' }, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={track ? tr('Трек {title}', { title: track.title }) : tr('Новый трек')}
        onPress={() => onPress(i)}
        style={[styles.card, { width: cover, height: cover }]}
      >
        {track ? (
          near && <CardArt track={track} size={cover} />
        ) : (
          <View style={styles.newCard}>
            <View style={styles.newPlus}>
              <Plus size={34} color={studio.onPrimary} strokeWidth={2.2} />
            </View>
            <Text style={styles.newTitle}>{tr('Новый трек')}</Text>
            <Text style={styles.newSub}>{tr('Аудио или видео')}</Text>
          </View>
        )}
      </Pressable>
    </Animated.View>
  );
});

/** The cover, or without one the dot mask that pulses on the beat while this track plays. */
function CardArt({ track, size }: { track: Track; size: number }) {
  // Still while another screen covers this one: the beat is drawn once.
  const focused = useIsFocused();
  const playing = usePlayer((s) => s.playing && s.trackId === track.id);
  const uri = coverUri(track);
  if (uri) return <Image source={{ uri }} style={{ width: size, height: size }} contentFit="cover" transition={200} />;
  return (
    <DotMask width={size} height={size} playing={playing && focused} bpm={track.bpm} beatBpm={track.bpm} beatOffset={track.beatOffset} />
  );
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: studio.backgroundBody },
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing[4] },
  side: { width: 44 },
  pill: {
    flex: 1,
    alignSelf: 'center',
    marginHorizontal: 'auto',
    maxWidth: 170,
    height: 40,
    borderRadius: 20,
    paddingLeft: 8,
    paddingRight: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  pillCover: { borderRadius: 12, borderWidth: 0 },
  pillText: { ...font.semibold, fontSize: 15, color: studio.textStrong },
  pressed: { opacity: 0.8, transform: [{ scale: 0.97 }] },
  stage: { flex: 1, justifyContent: 'center', paddingBottom: BOTTOM_SPACE - 24 },
  card: {
    borderRadius: 22,
    overflow: 'hidden',
    backgroundColor: studio.panel,
    shadowColor: '#000',
    shadowOpacity: isLight() ? 0.25 : 0.5,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 14 },
  },
  newCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 22,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: studio.outline,
    backgroundColor: studio.glass,
  },
  newPlus: {
    width: 72,
    height: 72,
    borderRadius: 36,
    marginBottom: 10,
    backgroundColor: studio.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newTitle: { ...font.bold, fontSize: 18, color: studio.textStrong },
  newSub: { ...font.regular, fontSize: 13, color: studio.textSecondary },
  caption: { alignItems: 'center', paddingHorizontal: spacing[8], marginTop: spacing[2], gap: 3 },
  title: { ...font.bold, fontSize: 21, letterSpacing: -0.4, color: studio.textStrong, textAlign: 'center' },
  sub: { ...font.regular, fontSize: 15, color: studio.textSecondary, textAlign: 'center' },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing[3], marginTop: spacing[5] },
  mix: {
    height: 46,
    paddingHorizontal: 22,
    borderRadius: 23,
    backgroundColor: studio.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  mixWide: { paddingHorizontal: 28 },
  mixRound: { backgroundColor: studio.primary },
  mixText: { ...font.bold, fontSize: 16, color: studio.onPrimary },
  round: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
