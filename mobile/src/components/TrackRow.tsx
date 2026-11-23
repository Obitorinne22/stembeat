import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Trash2 } from 'lucide-react-native';
import { useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Swipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { FadeOutLeft, interpolate, LinearTransition, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { coverUri } from '@/lib/files';
import { shortKey, timeAgo } from '@/lib/format';
import { presetById } from '@/lib/presets';
import { effectiveMix, type Track } from '@/lib/store';
import { spacing, studio, type } from '@/theme';
import { Vinyl } from './Vinyl';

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
          accessibilityLabel="Удалить трек"
          onPress={onPress}
          style={({ pressed }) => [styles.action, pressed && { opacity: 0.8 }]}
        >
          <Trash2 size={20} color="#FFFFFF" />
          <Text style={[type.button, { color: '#FFFFFF', fontSize: 12 }]}>Удалить</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

/**
 * A track row. With onDelete, swipe it left (or hold it) to reveal a red «Удалить» button, like in
 * iOS Mail (user asked, 2026-11-23). Swiping right is left to the screen (Медиатека pages).
 */
export function TrackRow({
  track,
  right,
  onLongPress,
  onDelete,
}: {
  track: Track;
  right?: React.ReactNode;
  onLongPress?: () => void;
  onDelete?: () => void;
}) {
  const swipe = useRef<SwipeableMethods>(null);
  if (!onDelete) return <Row track={track} right={right} onLongPress={onLongPress} />;
  return (
    // The row slides out to the left on delete and the rows below close the gap smoothly.
    <Animated.View exiting={FadeOutLeft.duration(220)} layout={LinearTransition.duration(220)}>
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

function Row({ track, right, onLongPress }: { track: Track; right?: React.ReactNode; onLongPress?: () => void }) {
  const busy = track.status === 'queued' || track.status === 'running';
  const failed = track.status === 'failed';
  const sub = failed
    ? 'Не получилось · нажми, чтобы узнать'
    : busy
      ? `Обработка · ${Math.round(track.progress * 100)}%`
      : `${track.preset ? presetById(track.preset).label : 'Свой микс'} · ${timeAgo(track.updatedAt)}`;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: busy || failed ? '/processing/[id]' : '/track/[id]', params: { id: track.id } })}
      onLongPress={onLongPress}
      delayLongPress={400}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
    >
      {/* With a cover the track shows as a square «box», like a release; otherwise its record. */}
      {coverUri(track) ? (
        <Image source={{ uri: coverUri(track)! }} style={styles.cover} contentFit="cover" />
      ) : (
        <Vinyl size={48} mix={effectiveMix(track)} glow={false} />
      )}
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={type.bodyStrong}>
          {track.title}
        </Text>
        <Text numberOfLines={1} style={[type.caption, { fontSize: 12, color: failed ? '#FF8FB4' : studio.textSecondary }]}>
          {sub}
        </Text>
      </View>
      {right ?? (track.bpm ? <Text style={type.mono}>{`${Math.round(track.bpm)} · ${shortKey(track.key)}`}</Text> : null)}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  actionWrap: { width: ACTION_W, paddingVertical: 6, paddingLeft: 8 },
  action: {
    flex: 1,
    borderRadius: 14,
    backgroundColor: '#FF3B5C',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  cover: { width: 48, height: 48, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: '#FFFFFF26' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: spacing[2] + 1,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: studio.hairline,
    // Opaque so the red button only shows where the row has slid away.
    backgroundColor: studio.backgroundBody,
  },
});
