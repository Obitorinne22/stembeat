// Glass pill that floats right above the bottom island (decided 2026-11-09: player and menu stack as
// one bottom block, like Apple Music). Processing: neon ring + big percent + stage. Playing: record,
// title, play/pause and a thin progress line along the bottom edge.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pause, Play, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { coverUri } from '@/lib/files';
import { useAudioFocus } from '@/lib/focus';
import { closePlayer, toggle, usePlayer } from '@/lib/player';
import { presetById } from '@/lib/presets';
import { closeScene, toggleScene, useScenePlayer } from '@/lib/scenePlayer';
import { useStore } from '@/lib/store';
import { spacing, studio, type } from '@/theme';
import { Glass } from './Glass';
import { ProgressRing } from './ProgressRing';
import { Halftone, halftoneFor } from './Halftone';

export const MINI_H = 64;

// The play position changes 4×/s. Only <Progress> listens to it, so the pill (blur, record, texts)
// is not rebuilt on every tick, and the line glides on the UI thread between ticks.
export function MiniPlayer() {
  const processing = useStore((s) => s.tracks.find((t) => t.status === 'queued' || t.status === 'running'));
  const current = useStore((s) => s.tracks.find((t) => t.id === s.nowPlayingId));
  const playing = usePlayer((s) => s.playing);
  const loadedId = usePlayer((s) => s.trackId);
  const owner = useAudioFocus((s) => s.owner);
  const scenePost = useScenePlayer((s) => s.post);
  const scenePlaying = useScenePlayer((s) => s.playing);

  // A track from Сцена is playing: the pill shows it (processing still wins, it needs attention).
  if (!processing && owner === 'scene' && scenePost) {
    const p = scenePost;
    const scene = { playing: scenePlaying };
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Открыть ${p.title}`}
        onPress={() => router.push({ pathname: '/post/[id]', params: { id: p.id } })}
      >
        <Glass strong style={styles.pill}>
          <CoverThumb uri={p.coverUrl} seed={p.id} />
          <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
            <Text numberOfLines={1} style={[type.bodyStrong, { fontSize: 14 }]}>
              {p.title}
            </Text>
            <Text numberOfLines={1} style={[type.caption, { fontSize: 12 }]}>
              {p.author.username}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={scene.playing ? 'Пауза' : 'Играть'}
            onPress={toggleScene}
            hitSlop={8}
            style={styles.play}
          >
            {scene.playing ? (
              <View style={styles.playDisc}>
                <Pause size={14} color={studio.onPrimary} fill={studio.onPrimary} />
              </View>
            ) : (
              <View style={styles.playDisc}>
                <Play size={14} color={studio.onPrimary} fill={studio.onPrimary} />
              </View>
            )}
          </Pressable>
          {!scene.playing && <Close onPress={closeScene} />}
          <Progress source="scene" />
        </Glass>
      </Pressable>
    );
  }
  const t = processing ?? current;
  if (!t) return null;

  const isProcessing = t === processing;
  const pct = Math.round(t.progress * 100);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Открыть ${t.title}`}
      onPress={() => router.push({ pathname: isProcessing ? '/processing/[id]' : '/track/[id]', params: { id: t.id } })}
    >
      <Glass strong style={styles.pill}>
        {isProcessing ? (
          <>
            <ProgressRing size={46} progress={t.progress} stroke={3} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[type.num, { fontSize: 20, lineHeight: 24 }]}>{pct}%</Text>
              <Text numberOfLines={1} style={[type.caption, { fontSize: 12 }]}>
                {t.stage} · {t.title}
              </Text>
            </View>
          </>
        ) : (
          <>
            <CoverThumb uri={coverUri(t)} seed={t.id} />
            <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
              <Text numberOfLines={1} style={[type.bodyStrong, { fontSize: 14 }]}>
                {t.title}
              </Text>
              <Text numberOfLines={1} style={[type.caption, { fontSize: 12 }]}>
                {t.preset ? presetById(t.preset).label : 'Свой микс'}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={playing ? 'Пауза' : 'Играть'}
              onPress={toggle}
              hitSlop={8}
              style={styles.play}
            >
              {playing ? (
                <View style={styles.playDisc}>
                <Pause size={14} color={studio.onPrimary} fill={studio.onPrimary} />
              </View>
              ) : (
                <View style={styles.playDisc}>
                <Play size={14} color={studio.onPrimary} fill={studio.onPrimary} />
              </View>
              )}
            </Pressable>
            {!playing && <Close onPress={closePlayer} />}
            {loadedId === t.id && <Progress source="studio" />}
          </>
        )}
      </Glass>
    </Pressable>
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
  const style = useAnimatedStyle(() => ({ width: x.value * width }));
  return (
    <View pointerEvents="none" style={styles.track} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Animated.View style={[styles.line, style]} />
    </View>
  );
}

/** The track's cover in the pill (user, 2026-11-28: no record here). Without one, a xerox halftone
 * square with a question mark, like an unknown sleeve. */
function CoverThumb({ uri, seed }: { uri?: string | null; seed: string }) {
  if (uri) return <Image source={{ uri }} style={styles.thumb} contentFit="cover" transition={200} />;
  return (
    <Halftone kind={halftoneFor(seed)} width={44} height={44} style={[styles.thumb, styles.thumbEmpty]}>
      <View style={styles.qBadge}>
        <Text style={styles.q}>?</Text>
      </View>
    </Halftone>
  );
}

/** Shown only on pause (user asked, 2026-11-12): closes the player and hides the pill. */
function Close({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Закрыть плеер" onPress={onPress} hitSlop={8} style={styles.close}>
      <X size={18} color={studio.textSecondary} strokeWidth={2.2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    height: MINI_H,
    borderRadius: MINI_H / 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    paddingLeft: 10,
    paddingRight: spacing[3],
  },
  thumb: { width: 44, height: 44, borderRadius: 6, borderWidth: 1.5, borderColor: studio.textPrimary },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center' },
  qBadge: { width: 22, height: 22, borderRadius: 11, backgroundColor: studio.backgroundBody, alignItems: 'center', justifyContent: 'center' },
  q: { fontFamily: 'Oswald_700Bold', fontSize: 15, lineHeight: 19, color: studio.textPrimary },
  play: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  // Concept: a paper disc with a black glyph.
  playDisc: { width: 34, height: 34, borderRadius: 17, backgroundColor: studio.primary, alignItems: 'center', justifyContent: 'center' },
  close: { width: 36, height: 44, marginLeft: -spacing[2], alignItems: 'center', justifyContent: 'center' },
  track: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2 },
  line: { height: 2, backgroundColor: studio.textPrimary, opacity: 0.8 },
});
