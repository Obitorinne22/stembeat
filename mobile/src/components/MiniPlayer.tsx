// White card on the dock, right above the tab island (2026-12-24 reference): cover, title and author,
// a heart and a black pause pill; a thin progress line on a pale rail runs along the card's bottom edge. Swipe it left / right for the next / previous track. A track being split no longer takes the pill over: its progress is on the «+» of the
// tab bar, and the player stays as it is (user asked, 2026-12-21).
import { router } from 'expo-router';
import { Heart, Pause, Play, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { coverUri } from '@/lib/files';
import { useAudioFocus } from '@/lib/focus';
import { closePlayer, skipNext, skipPrev, toggle, usePlayer } from '@/lib/player';
import { presetById } from '@/lib/presets';
import { setLiked } from '@/lib/scene';
import { closeScene, skipScene, skipSceneBack, toggleScene, useScenePlayer } from '@/lib/scenePlayer';
import { useStore } from '@/lib/store';
import { dock, font, spacing } from '@/theme';
import { CoverDisc } from './CoverDisc';
import { SwipeTrack } from './SwipeTrack';
import { postSeed } from '@/lib/artSeed';
import { tr } from '@/lib/i18n';

export const MINI_H = 66;

// The play position changes 4×/s. Only <Progress> listens to it, so the pill (blur, record, texts)
// is not rebuilt on every tick, and the line glides on the UI thread between ticks.
export function MiniPlayer() {
  const current = useStore((s) => s.tracks.find((t) => t.id === s.nowPlayingId));
  const playing = usePlayer((s) => s.playing);
  const loadedId = usePlayer((s) => s.trackId);
  const owner = useAudioFocus((s) => s.owner);
  const scenePost = useScenePlayer((s) => s.post);
  const scenePlaying = useScenePlayer((s) => s.playing);

  // A track from Сцена is playing: the pill shows it.
  if (owner === 'scene' && scenePost) {
    const p = scenePost;
    const scene = { playing: scenePlaying };
    return (
      <SwipeTrack onNext={skipScene} onPrev={skipSceneBack}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tr('Открыть {title}', { title: p.title })}
        accessibilityHint={tr('Смахни влево или вправо, чтобы переключить трек')}
        onPress={() => router.push({ pathname: '/post/[id]', params: { id: p.id } })}
      >
        <View style={styles.pill}>
          <CoverDisc size={46} uri={p.coverUrl} seed={postSeed(p.id)} style={styles.cover} />
          <View style={styles.copy}>
            <Text numberOfLines={1} style={styles.title}>
              {p.title}
            </Text>
            <Text numberOfLines={1} style={styles.sub}>
              {p.author.username}
            </Text>
          </View>
          <Like
            on={p.liked}
            onPress={() => {
              const next = !p.liked;
              useScenePlayer.setState((st) => (st.post && st.post.id === p.id ? { post: { ...st.post, liked: next } } : st));
              void setLiked(p.id, next).catch(() => {});
            }}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={scene.playing ? tr('Пауза') : tr('Играть')}
            onPress={toggleScene}
            hitSlop={8}
            style={styles.play}
          >
            {scene.playing ? (
              <View style={styles.playDisc}>
                <Pause size={16} color={dock.card} fill={dock.card} />
              </View>
            ) : (
              <View style={styles.playDisc}>
                <Play size={16} color={dock.card} fill={dock.card} />
              </View>
            )}
          </Pressable>
          {!scene.playing && <Close onPress={closeScene} />}
          <Progress source="scene" />
        </View>
      </Pressable>
      </SwipeTrack>
    );
  }
  const t = current;
  if (!t) return null;

  return (
    <SwipeTrack onNext={skipNext} onPrev={skipPrev}>
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tr('Открыть {title}', { title: t.title })}
      accessibilityHint={tr('Смахни влево или вправо, чтобы переключить трек')}
      onPress={() => router.push({ pathname: '/player/[id]', params: { id: t.id } })}
    >
      <View style={styles.pill}>
        <CoverDisc size={46} uri={coverUri(t)} seed={t.id} style={styles.cover} />
        <View style={styles.copy}>
          <Text numberOfLines={1} style={styles.title}>
            {t.title}
          </Text>
          <Text numberOfLines={1} style={styles.sub}>
            {t.preset ? presetById(t.preset).label : tr('Свой микс')}
          </Text>
        </View>
        <Like on={!!t.liked} onPress={() => useStore.getState().updateTrack(t.id, { liked: !t.liked })} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={playing ? tr('Пауза') : tr('Играть')}
          onPress={toggle}
          hitSlop={8}
          style={styles.play}
        >
          {playing ? (
            <View style={styles.playDisc}>
            <Pause size={16} color={dock.card} fill={dock.card} />
          </View>
          ) : (
            <View style={styles.playDisc}>
            <Play size={16} color={dock.card} fill={dock.card} />
          </View>
          )}
        </Pressable>
        {!playing && <Close onPress={closePlayer} />}
        {loadedId === t.id && <Progress source="studio" />}
      </View>
    </Pressable>
    </SwipeTrack>
  );
}

/** Thin line along the pill's bottom edge. Each tick glides to the next position over the tick's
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
      <Heart size={22} strokeWidth={1.9} color={on ? dock.ink : dock.icon} fill={on ? dock.ink : 'transparent'} />
    </Pressable>
  );
}

/** Shown only on pause (user asked, 2026-11-12): closes the player and hides the pill. */
function Close({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={tr('Закрыть плеер')} onPress={onPress} hitSlop={8} style={styles.close}>
      <X size={18} color={dock.iconMuted} strokeWidth={2.2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    height: MINI_H,
    borderRadius: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    paddingLeft: 9,
    paddingRight: 9,
    backgroundColor: dock.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: dock.hairline,
    shadowColor: dock.shadow,
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  cover: { borderRadius: 11, borderWidth: 0 },
  copy: { flex: 1, minWidth: 0, gap: 1 },
  title: { ...font.bold, fontSize: 15, color: dock.textPrimary, letterSpacing: -0.2 },
  sub: { ...font.regular, fontSize: 13, color: dock.textSecondary },
  like: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  play: { height: 44, alignItems: 'center', justifyContent: 'center' },
  // Black pill with a white glyph, as in the reference.
  playDisc: { width: 54, height: 38, borderRadius: 19, backgroundColor: dock.ink, alignItems: 'center', justifyContent: 'center' },
  close: { width: 30, height: 44, marginLeft: -spacing[1], alignItems: 'center', justifyContent: 'center' },
  track: { position: 'absolute', left: 20, right: 20, bottom: 4, height: 2, borderRadius: 1, overflow: 'hidden', backgroundColor: dock.highlight },
  line: { height: 2, backgroundColor: dock.ink },
});
