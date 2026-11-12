// Glass pill that floats right above the bottom island (decided 2026-11-09: player and menu stack as
// one bottom block, like Apple Music). Processing: neon ring + big percent + stage. Playing: record,
// title, play/pause and a thin progress line along the bottom edge.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pause, Play, X } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { coverUri } from '@/lib/files';
import { useAudioFocus } from '@/lib/focus';
import { closePlayer, toggle, usePlayer } from '@/lib/player';
import { presetById } from '@/lib/presets';
import { closeScene, toggleScene, useScenePlayer } from '@/lib/scenePlayer';
import { effectiveMix, useStore } from '@/lib/store';
import { spacing, studio, type } from '@/theme';
import { Glass } from './Glass';
import { ProgressRing } from './ProgressRing';
import { Vinyl } from './Vinyl';

export const MINI_H = 64;

export function MiniPlayer() {
  const tracks = useStore((s) => s.tracks);
  const nowPlayingId = useStore((s) => s.nowPlayingId);
  const playing = usePlayer((s) => s.playing);
  const position = usePlayer((s) => s.position);
  const duration = usePlayer((s) => s.duration);
  const loadedId = usePlayer((s) => s.trackId);
  const owner = useAudioFocus((s) => s.owner);
  const scene = useScenePlayer();

  const processing = tracks.find((t) => t.status === 'queued' || t.status === 'running');
  // A track from Сцена is playing: the pill shows it (processing still wins, it needs attention).
  if (!processing && owner === 'scene' && scene.post) {
    const p = scene.post;
    const done = scene.duration > 0 ? Math.min(1, scene.position / scene.duration) : 0;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Открыть ${p.title}`}
        onPress={() => router.push({ pathname: '/post/[id]', params: { id: p.id } })}
      >
        <Glass strong glow={scene.playing} style={styles.pill}>
          {p.coverUrl ? (
            <Image source={{ uri: p.coverUrl }} style={{ width: 44, height: 44, borderRadius: 10 }} contentFit="cover" />
          ) : (
            <Vinyl size={44} mix={{ vocals: 1, drums: 1, bass: 1, other: 1 }} glow={false} playing={scene.playing} />
          )}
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
              <Pause size={18} color={studio.textPrimary} fill={studio.textPrimary} />
            ) : (
              <Play size={18} color={studio.textPrimary} fill={studio.textPrimary} />
            )}
          </Pressable>
          {!scene.playing && <Close onPress={closeScene} />}
          <View style={[styles.line, { width: `${done * 100}%` }]} />
        </Glass>
      </Pressable>
    );
  }
  const current = tracks.find((t) => t.id === nowPlayingId);
  const t = processing ?? current;
  if (!t) return null;

  const isProcessing = t === processing;
  const pct = Math.round(t.progress * 100);
  const played = !isProcessing && loadedId === t.id && duration > 0 ? Math.min(1, position / duration) : 0;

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
            <Vinyl size={44} mix={effectiveMix(t)} glow={false} playing={playing} cover={coverUri(t)} />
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
                <Pause size={18} color={studio.textPrimary} fill={studio.textPrimary} />
              ) : (
                <Play size={18} color={studio.textPrimary} fill={studio.textPrimary} />
              )}
            </Pressable>
            {!playing && <Close onPress={closePlayer} />}
            <View style={[styles.line, { width: `${played * 100}%` }]} />
          </>
        )}
      </Glass>
    </Pressable>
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
  play: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  close: { width: 36, height: 44, marginLeft: -spacing[2], alignItems: 'center', justifyContent: 'center' },
  line: { position: 'absolute', left: 0, bottom: 0, height: 2, backgroundColor: studio.textPrimary, opacity: 0.8 },
});
