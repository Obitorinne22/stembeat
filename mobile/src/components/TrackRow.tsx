import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Heart, Pause, Trash2 } from 'lucide-react-native';
import { useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Swipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { FadeOutLeft, interpolate, LinearTransition, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { coverUri } from '@/lib/files';
import { timeAgo } from '@/lib/format';
import { formatTime, load, pause, play, usePlayer } from '@/lib/player';
import { presetById } from '@/lib/presets';
import { useStore, type Track } from '@/lib/store';
import { font, spacing, studio, type, themed, isLight } from '@/theme';
import { CoverDisc } from './CoverDisc';
import { tr } from '@/lib/i18n';

const ACTION_W = 92;

/** Red «Удалить» behind the row: slides in with the swipe and grows a little as it opens. */
function DeleteAction({ progress, onPress }: { progress: SharedValue<number>; onPress: () => void }) {
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.4, 1], [0, 0.8, 1], 'clamp'),
    transform: [{ scale: interpolate(progress.value, [0, 1], [0.7, 1], 'clamp') }],
  }));
  return (
    <View style={styles.actionWrap}>
      <Animated.View style={[{ flex: 1 }, style]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tr('Удалить трек')}
          onPress={onPress}
          style={({ pressed }) => [styles.action, pressed && { opacity: 0.8 }]}
        >
          <Trash2 size={20} color="#FFFFFF" />
          <Text style={[type.button, { color: '#FFFFFF', fontSize: 12 }]}>{tr('Удалить')}</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

/**
 * A track row. With onDelete, swipe it left (or hold it) to reveal a red «Удалить» button, like in
 * iOS Mail (user asked, 2026-11-23). Swiping right is left to the screen (Медиатека pages).
 * A tap only plays it (again: pauses): the big player opens from the mini-player (user, 2026-12-25:
 * «не обязательно постоянно открывать этот плеер»). `opens`: where there is no mini-player.
 */
export function TrackRow({
  track,
  right,
  onLongPress,
  onDelete,
  opens,
}: {
  track: Track;
  opens?: boolean;
  right?: React.ReactNode;
  onLongPress?: () => void;
  onDelete?: () => void;
}) {
  const swipe = useRef<SwipeableMethods>(null);
  if (!onDelete)
    return (
      <View style={styles.bleed}>
        <Row track={track} opens={opens} right={right} onLongPress={onLongPress} />
      </View>
    );
  return (
    // The row slides out to the left on delete and the rows below close the gap smoothly.
    <Animated.View style={styles.bleed} exiting={FadeOutLeft.duration(220)} layout={LinearTransition.duration(220)}>
    <Swipeable
      ref={swipe}
      friction={1.6}
      rightThreshold={ACTION_W / 2}
      overshootRight={false}
      dragOffsetFromLeft={10000}
      renderRightActions={(progress) => (
        <DeleteAction
          progress={progress}
          onPress={() => {
            swipe.current?.close();
            onDelete();
          }}
        />
      )}
    >
      <Row
        track={track}
        opens={opens}
        right={right}
        onLongPress={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          swipe.current?.openRight();
        }}
      />
    </Swipeable>
    </Animated.View>
  );
}

/** Row in the 2026-12-24 reference style: square cover, title, what it is, heart and length; the
 * track in the player sits on a raised plate with a pause glyph over its cover. */
function Row({ track, opens, right, onLongPress }: { track: Track; opens?: boolean; right?: React.ReactNode; onLongPress?: () => void }) {
  const busy = track.status === 'queued' || track.status === 'running';
  const failed = track.status === 'failed';
  const current = usePlayer((s) => s.trackId === track.id);
  const playing = usePlayer((s) => s.playing && s.trackId === track.id);
  const label = (track.preset && presetById(track.preset)?.label) || tr('Свой микс');
  const sub = failed
    ? tr('Не получилось · нажми, чтобы узнать')
    : busy
      ? tr('Обработка · {0}%', { 0: Math.round(track.progress * 100) })
      : track.plain
        ? tr('Трек · {0}', { 0: timeAgo(track.updatedAt) })
        : `${label} · ${timeAgo(track.updatedAt)}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: current }}
      onPress={() => {
        if (busy || failed) return router.push({ pathname: '/processing/[id]', params: { id: track.id } });
        if (opens) return router.push({ pathname: '/player/[id]', params: { id: track.id, autoplay: '1' } });
        if (playing) return pause();
        load(track);
        void play();
      }}
      onLongPress={onLongPress}
      delayLongPress={400}
      style={({ pressed }) => [styles.row, current && styles.rowOn, { opacity: pressed ? 0.7 : 1 }]}
    >
      <View>
        <CoverDisc size={54} uri={coverUri(track)} style={styles.cover} />
        {playing ? (
          <View style={styles.veil}>
            <Pause size={20} color="#FFFFFF" fill="#FFFFFF" />
          </View>
        ) : null}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={1} style={styles.title}>
          {track.title}
        </Text>
        <Text numberOfLines={1} style={[styles.sub]}>
          {sub}
        </Text>
      </View>
      {right ?? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={track.liked ? tr('Убрать из любимых') : tr('В любимые')}
            hitSlop={8}
            onPress={() => useStore.getState().updateTrack(track.id, { liked: !track.liked })}
          >
            <Heart
              size={22}
              strokeWidth={1.9}
              color={studio.textStrong}
              fill={track.liked ? studio.textStrong : 'transparent'}
            />
          </Pressable>
          <Text style={styles.time}>{track.duration ? formatTime(track.duration) : '—'}</Text>
        </>
      )}
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  actionWrap: { width: ACTION_W, paddingVertical: 6, paddingLeft: 8 },
  action: {
    flex: 1,
    borderRadius: 14,
    backgroundColor: studio.red,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  // The raised plate runs a little past the page margin. The margin sits on the wrapper: on the row
  // itself the swipe container cut the plate's sides off (user, 2026-12-25).
  bleed: { marginHorizontal: -spacing[2] },
  row: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: spacing[2],
    paddingHorizontal: spacing[2],
    borderRadius: 20,
    // Opaque so the red button only shows where the row has slid away.
    backgroundColor: studio.backgroundBody,
  },
  // The same shade as glass over black, but opaque (see above).
  rowOn: { backgroundColor: isLight() ? '#E9E6DF' : '#171716' },
  cover: { borderRadius: 12, borderWidth: 0 },
  veil: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { ...font.bold, fontSize: 17, letterSpacing: -0.3, color: studio.textStrong },
  sub: { ...font.regular, fontSize: 13, color: studio.textSecondary },
  time: { ...font.semibold, fontSize: 15, minWidth: 40, textAlign: 'right', color: studio.textSecondary, fontVariant: ['tabular-nums'] },
}));
