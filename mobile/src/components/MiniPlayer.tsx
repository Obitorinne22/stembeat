// Row above the tab bar: shows the track in progress (with a progress line) or the one loaded in the player.
import { router } from 'expo-router';
import { Pause, Play } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { toggle, usePlayer } from '@/lib/player';
import { presetById } from '@/lib/presets';
import { effectiveMix, useStore } from '@/lib/store';
import { GUTTER, spacing, studio, type } from '@/theme';
import { IconButton } from './ui';
import { Vinyl } from './Vinyl';

export function MiniPlayer() {
  const tracks = useStore((s) => s.tracks);
  const nowPlayingId = useStore((s) => s.nowPlayingId);
  const playing = usePlayer((s) => s.playing);

  const processing = tracks.find((t) => t.status === 'queued' || t.status === 'running');
  const current = tracks.find((t) => t.id === nowPlayingId);
  const t = processing ?? current;
  if (!t) return null;

  const isProcessing = t === processing;
  const subtitle = isProcessing
    ? `Обработка · ${t.stage.toLowerCase()}`
    : `${playing ? 'Играет' : 'Пауза'}: ${t.preset ? presetById(t.preset).label : 'свой микс'}`;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Открыть ${t.title}`}
      onPress={() =>
        router.push({ pathname: isProcessing ? '/processing/[id]' : '/track/[id]', params: { id: t.id } })
      }
      style={styles.row}
    >
      {isProcessing && <View style={[styles.progress, { width: `${Math.round(t.progress * 100)}%` }]} />}
      <Vinyl size={40} mix={effectiveMix(t)} glow={false} playing={!isProcessing && playing} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text numberOfLines={1} style={[type.bodyStrong, { fontSize: 14 }]}>
          {t.title}
        </Text>
        <Text numberOfLines={1} style={[type.caption, { fontSize: 12 }]}>
          {subtitle}
        </Text>
      </View>
      {isProcessing ? (
        <Text style={[type.mono, { fontSize: 13, color: studio.textPrimary }]}>{Math.round(t.progress * 100)}%</Text>
      ) : (
        <IconButton label={playing ? 'Пауза' : 'Играть'} filled onPress={toggle}>
          {playing ? (
            <Pause size={16} color={studio.onPrimary} fill={studio.onPrimary} />
          ) : (
            <Play size={16} color={studio.onPrimary} fill={studio.onPrimary} />
          )}
        </IconButton>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    paddingHorizontal: GUTTER,
    paddingVertical: spacing[2] + 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: studio.hairline,
  },
  progress: {
    position: 'absolute',
    left: 0,
    top: -1,
    height: 2,
    backgroundColor: studio.primary,
    shadowColor: '#FFFFFF',
    shadowOpacity: 0.5,
    shadowRadius: 6,
  },
});
