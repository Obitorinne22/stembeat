// The mini-player: a capsule of glass right above the tab bar, like Apple Music (user, 2026-12-25):
// cover, title and author, a heart, play, a thin progress line. Swipe it left / right for the next /
// previous track: only what lies on the glass moves, the glass stays. Pull it up and it unfolds into
// the full player (PullUp.tsx). A track being split does not take
// it over: its progress is on the «+» of the tab bar (user asked, 2026-12-21).
import { router } from 'expo-router';
import { Heart, Pause, Play, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { coverUri } from '@/lib/files';
import { useAudioFocus } from '@/lib/focus';
import { closePlayer, skipNext, skipPrev, toggle, usePlayer } from '@/lib/player';
import { presetById } from '@/lib/presets';
import { setLiked } from '@/lib/scene';
import { closeScene, skipScene, skipSceneBack, toggleScene, useScenePlayer } from '@/lib/scenePlayer';
import { useStore } from '@/lib/store';
import { dock, font, spacing, themed } from '@/theme';
import { CoverDisc } from './CoverDisc';
import { LiquidGlass } from './LiquidGlass';
import { usePullUp, type Playing } from './PullUp';
import { SwipeTrack } from './SwipeTrack';
import { tr } from '@/lib/i18n';

export const MINI_H = 60;

export function MiniPlayer({ over }: { over?: string }) {
  const track = useStore((s) => s.tracks.find((t) => t.id === s.nowPlayingId));
  const studioPlaying = usePlayer((s) => s.playing);
  const loadedId = usePlayer((s) => s.trackId);
  const owner = useAudioFocus((s) => s.owner);
  const post = useScenePlayer((s) => s.post);
  const scenePlaying = useScenePlayer((s) => s.playing);

  // A track from Сцена is playing: the capsule shows it, and its author's name leads to their page.
  if (owner === 'scene' && post) {
    return (
      <Capsule
        over={over}
        title={post.title}
        sub={post.author.username}
        onSub={() => router.push({ pathname: '/artist/[username]', params: { username: post.author.username } })}
        uri={post.coverUrl}
        playing={scenePlaying}
        liked={post.liked}
        kind="scene"
        source="scene"
        onOpen={() => router.push({ pathname: '/post/[id]', params: { id: post.id } })}
        onLike={() => {
          const next = !post.liked;
          useScenePlayer.setState((st) => (st.post && st.post.id === post.id ? { post: { ...st.post, liked: next } } : st));
          void setLiked(post.id, next).catch(() => {});
        }}
        onToggle={toggleScene}
        onClose={closeScene}
        onNext={skipScene}
        onPrev={skipSceneBack}
      />
    );
  }
  if (!track) return null;
  return (
    <Capsule
      over={over}
      title={track.title}
      sub={track.preset ? presetById(track.preset).label : tr('Свой микс')}
      uri={coverUri(track)}
      playing={studioPlaying}
      liked={!!track.liked}
      kind="track"
      source={loadedId === track.id ? 'studio' : null}
      onOpen={() => router.push({ pathname: '/player/[id]', params: { id: track.id } })}
      onLike={() => useStore.getState().updateTrack(track.id, { liked: !track.liked })}
      onToggle={toggle}
      onClose={closePlayer}
      onNext={skipNext}
      onPrev={skipPrev}
    />
  );
}

function Capsule({ over, title, sub, onSub, uri, playing, liked, kind, source, onOpen, onLike, onToggle, onClose, onNext, onPrev }: {
  over?: string;
  title: string;
  sub: string;
  onSub?: () => void;
  uri: string | null | undefined;
  playing: boolean;
  liked: boolean;
  kind: Playing;
  source: 'scene' | 'studio' | null;
  onOpen: () => void;
  onLike: () => void;
  onToggle: () => void;
  onClose: () => void;
  onNext: () => void;
  onPrev: () => void;
}) {
  const Glyph = playing ? Pause : Play;
  const pullUp = usePullUp(kind);
  return (
    <GestureDetector gesture={pullUp.gesture}>
    <Animated.View collapsable={false} style={pullUp.style}>
    <LiquidGlass radius={MINI_H / 2} over={over} style={{ height: MINI_H }}>
      <View style={styles.clip}>
        <SwipeTrack onNext={onNext} onPrev={onPrev}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr('Открыть {title}', { title })}
            accessibilityHint={tr('Смахни влево или вправо, чтобы переключить трек')}
            onPress={onOpen}
            style={styles.pill}
          >
            <CoverDisc size={42} uri={uri} style={styles.cover} />
            <View style={styles.copy}>
              <Text numberOfLines={1} style={styles.title}>
                {title}
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.sub, onSub && styles.subLink]}
                onPress={onSub ? (e) => (e.stopPropagation?.(), onSub()) : undefined}
                accessibilityRole={onSub ? 'link' : undefined}
                accessibilityLabel={onSub ? tr('Профиль {username}', { username: sub }) : undefined}
                suppressHighlighting
              >
                {sub}
              </Text>
            </View>
            <Like on={liked} onPress={onLike} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={playing ? tr('Пауза') : tr('Играть')}
              onPress={onToggle}
              hitSlop={6}
              style={styles.play}
            >
              <Glyph size={23} color={dock.ink} fill={dock.ink} />
            </Pressable>
            {!playing && <Close onPress={onClose} />}
          </Pressable>
        </SwipeTrack>
        {source ? <Progress source={source} /> : null}
      </View>
    </LiquidGlass>
    </Animated.View>
    </GestureDetector>
  );
}

/** Thin line along the capsule's bottom edge. Each tick glides to the next position over the tick's
 * length, so it moves continuously instead of jumping 4 times a second. */
function Progress({ source }: { source: 'scene' | 'studio' }) {
  const studioDone = usePlayer((s) => (s.duration > 0 ? Math.min(1, s.position / s.duration) : 0));
  const sceneDone = useScenePlayer((s) => (s.duration > 0 ? Math.min(1, s.position / s.duration) : 0));
  const done = source === 'scene' ? sceneDone : studioDone;
  const [width, setWidth] = useState(0);
  const x = useSharedValue(done);
  useEffect(() => {
    // A jump back (seek, next track) snaps; forward motion glides.
    x.set(done < x.get() ? done : withTiming(done, { duration: 260, easing: Easing.linear }));
  }, [done, x]);
  // Full-width line slid left: a transform, not a width change each frame (see reveal.ts).
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: (x.value - 1) * width }] }));
  return (
    <View pointerEvents="none" style={styles.track} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Animated.View style={[styles.line, style]} />
    </View>
  );
}

/** Heart: a like for a Сцена post, «в избранное» for an own track (the ♥ shelf in Медиатека). */
function Like({ on, onPress }: { on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={on ? tr('Убрать из любимых') : tr('В любимые')}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      hitSlop={6}
      style={styles.like}
    >
      <Heart size={22} strokeWidth={1.9} color={dock.ink} fill={on ? dock.ink : 'transparent'} />
    </Pressable>
  );
}

/** Shown only on pause (user asked, 2026-11-12): closes the player and hides the pill. */
function Close({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={tr('Закрыть плеер')} onPress={onPress} hitSlop={8} style={styles.close}>
      <X size={18} color={dock.textSecondary} strokeWidth={2.2} />
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  clip: { height: MINI_H, borderRadius: MINI_H / 2, overflow: 'hidden' },
  pill: { height: MINI_H, flexDirection: 'row', alignItems: 'center', gap: spacing[2], paddingLeft: 12, paddingRight: 12 },
  cover: { borderRadius: 11 },
  copy: { flex: 1, minWidth: 0, gap: 1, marginLeft: 3 },
  title: { ...font.bold, fontSize: 15, color: dock.textPrimary, letterSpacing: -0.2 },
  sub: { ...font.regular, fontSize: 13, color: dock.textSecondary },
  // The link is as wide as the name, the rest of the line still opens the track.
  subLink: { alignSelf: 'flex-start', paddingRight: 12, paddingBottom: 3 },
  like: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  play: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  close: { width: 32, height: 44, alignItems: 'center', justifyContent: 'center' },
  track: { position: 'absolute', left: 30, right: 30, bottom: 3, height: 2, borderRadius: 1, overflow: 'hidden', backgroundColor: dock.highlight },
  line: { height: 2, backgroundColor: dock.ink },
}));
