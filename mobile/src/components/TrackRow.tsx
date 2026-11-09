import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { shortKey, timeAgo } from '@/lib/format';
import { presetById } from '@/lib/presets';
import { effectiveMix, type Track } from '@/lib/store';
import { spacing, studio, type } from '@/theme';
import { Vinyl } from './Vinyl';

export function TrackRow({
  track,
  right,
  onLongPress,
}: {
  track: Track;
  right?: React.ReactNode;
  onLongPress?: () => void;
}) {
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
      onPress={() =>
        router.push({ pathname: busy || failed ? '/processing/[id]' : '/track/[id]', params: { id: track.id } })
      }
      onLongPress={onLongPress}
      delayLongPress={400}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
    >
      <Vinyl size={44} mix={effectiveMix(track)} glow={false} />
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
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: spacing[2] + 1,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: studio.hairline,
  },
});
