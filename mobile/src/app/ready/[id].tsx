// A saved mix from Медиатека → Готовые, opened to listen: a plain music player (big cover, name,
// seek bar, previous / play / next) instead of the record with stems, because a finished file has
// nothing to mix (user asked, 2026-11-12). The name and cover of the saved file can be changed here.
import { useAudioPlayer, useAudioPlayerStatus, setAudioModeAsync } from 'expo-audio';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronDown, Pause, Pencil, Play, Send, Share2, SkipBack, SkipForward } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, Animated, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SeekBar } from '@/components/SeekBar';
import { useDragToClose } from '@/components/useDragToClose';
import { TrackInfoSheet } from '@/components/TrackInfoSheet';
import { IconButton, PillButton } from '@/components/ui';
import { coverUri, exportUri, shareFile } from '@/lib/files';
import { timeAgo } from '@/lib/format';
import { formatTime, pause as pauseStudio } from '@/lib/player';
import { pauseScene } from '@/lib/scenePlayer';
import { useStore } from '@/lib/store';
import { GUTTER, spacing, studio, type } from '@/theme';
import { CoverDisc } from '@/components/CoverDisc';

export default function ReadyPlayer() {
  const { id, file } = useLocalSearchParams<{ id: string; file: string }>();
  const tracks = useStore((s) => s.tracks);
  const updateExport = useStore((s) => s.updateExport);
  const { width, height } = useWindowDimensions();
  const [edit, setEdit] = useState(false);
  /** While the seek bar is dragged the time label follows the finger, not the player. */
  const [dragAt, setDragAt] = useState<number | null>(null);
  // Swipe down on the header or the cover closes the player (user, 2026-11-28); the seek bar and
  // buttons below keep their own touches.
  const drag = useDragToClose(() => router.back(), 110);

  // Every saved file, newest first: the same order as the «Готовые» list, for previous / next.
  const all = tracks.flatMap((t) => (t.exports ?? []).map((e) => ({ t, e }))).sort((a, b) => b.e.at - a.e.at);
  const index = all.findIndex((x) => x.t.id === id && x.e.file === file);
  const here = index >= 0 ? all[index] : null;
  const uri = here ? exportUri(here.e) : null;

  const player = useAudioPlayer(uri, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);

  // One sound at a time: the studio and Сцена players stop when a saved file opens.
  useEffect(() => {
    pauseStudio();
    pauseScene();
    void setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' });
  }, []);

  const go = (step: number) => {
    const next = all[index + step];
    if (next) router.setParams({ id: next.t.id, file: next.e.file });
  };

  // At the end go on to the next saved file, like a playlist; the last one rewinds and stops.
  useEffect(() => {
    if (!status.didJustFinish) return;
    const next = all[index + 1];
    if (next) router.setParams({ id: next.t.id, file: next.e.file });
    else void player.seekTo(0);
  }, [status.didJustFinish]); // eslint-disable-line react-hooks/exhaustive-deps

  // Start playing as soon as a file is loaded: on opening the screen and after previous / next.
  useEffect(() => {
    if (uri && status.isLoaded) player.play();
  }, [status.isLoaded, uri]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!here) {
    return (
      <SafeAreaView style={styles.center}>
        <Text style={type.title}>Файл не найден</Text>
        <PillButton label="Назад" onPress={() => router.back()} />
      </SafeAreaView>
    );
  }

  const { t, e } = here;
  const title = e.title ?? t.title;
  const cover = coverUri({ cover: e.cover }) ?? coverUri(t);
  const duration = status.duration || 0;
  const position = dragAt ?? status.currentTime ?? 0;
  const art = Math.min(width - GUTTER * 2, height * 0.42);

  const toggle = () => {
    if (!uri) return Alert.alert('Файл не найден', 'Сохрани трек ещё раз.');
    if (status.playing) player.pause();
    else player.play();
  };
  const share = async () => {
    if (!uri) return Alert.alert('Файл не найден', 'Сохрани трек ещё раз.');
    try {
      await shareFile(uri, e.format);
    } catch (err) {
      Alert.alert('Не получилось', (err as Error).message);
    }
  };

  return (
    <Animated.View style={[{ flex: 1, backgroundColor: studio.backgroundBody }, drag.style]}>
    <SafeAreaView style={{ flex: 1 }}>
      <View {...drag.handlers}>
      <View style={styles.top}>
        <IconButton label="Закрыть" onPress={() => router.back()}>
          <ChevronDown size={20} color={studio.textPrimary} />
        </IconButton>
        <Text style={type.label}>Готовый трек</Text>
        <IconButton label="Отправить файл" onPress={share}>
          <Share2 size={18} color={studio.textPrimary} />
        </IconButton>
      </View>

      <View style={styles.grab}>
        <View style={styles.handle} />
      </View>
      </View>

      <View style={styles.body}>
        <View {...drag.handlers} style={[styles.art, { width: art, height: art }]}>
          {cover ? (
            <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" />
          ) : (
            <CoverDisc size={art * 0.78} seed={t.id} />
          )}
        </View>

        <View style={styles.titleRow}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text numberOfLines={1} style={[type.bodyStrong, { fontSize: 22, lineHeight: 28 }]}>
              {title}
            </Text>
            <Text numberOfLines={1} style={type.caption}>
              {e.label} · {e.format.toUpperCase()} · {timeAgo(e.at)}
            </Text>
          </View>
          <IconButton label="Изменить название и обложку" onPress={() => setEdit(true)}>
            <Pencil size={18} color={studio.textPrimary} />
          </IconButton>
        </View>

        <View style={{ alignSelf: 'stretch' }}>
          <SeekBar
            accessibilityLabel="Перемотка"
            seed={`${t.id}${e.file}`}
            value={duration > 0 ? Math.min(1, (status.currentTime ?? 0) / duration) : 0}
            onLive={(v) => setDragAt(v * duration)}
            onChange={(v) => {
              void player.seekTo(v * duration);
              setDragAt(null);
            }}
          />
          <View style={styles.times}>
            <Text style={type.mono}>{formatTime(position)}</Text>
            <Text style={type.mono}>{formatTime(duration)}</Text>
          </View>
        </View>

        <View style={styles.controls}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Предыдущий"
            disabled={index <= 0}
            onPress={() => go(-1)}
            hitSlop={12}
            style={{ opacity: index <= 0 ? 0.35 : 1 }}
          >
            <SkipBack size={30} color={studio.textPrimary} fill={studio.textPrimary} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={status.playing ? 'Пауза' : 'Играть'}
            onPress={toggle}
            style={({ pressed }) => [styles.play, { transform: [{ scale: pressed ? 0.94 : 1 }] }]}
          >
            {status.playing ? (
              <Pause size={30} color={studio.onPrimary} fill={studio.onPrimary} />
            ) : (
              <Play size={30} color={studio.onPrimary} fill={studio.onPrimary} style={{ marginLeft: 3 }} />
            )}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Следующий"
            disabled={index >= all.length - 1}
            onPress={() => go(1)}
            hitSlop={12}
            style={{ opacity: index >= all.length - 1 ? 0.35 : 1 }}
          >
            <SkipForward size={30} color={studio.textPrimary} fill={studio.textPrimary} />
          </Pressable>
        </View>

        {/* Saved files are what people publish: the way to Сцена is right under the player. */}
        <PillButton
          label={e.postId ? 'Открыть на Сцене' : 'Выложить на Сцену'}
          icon={<Send size={16} color={e.postId ? studio.textStrong : studio.textSecondary} />}
          style={{ alignSelf: 'stretch' }}
          onPress={() => {
            player.pause();
            if (e.postId) router.push({ pathname: '/post/[id]', params: { id: e.postId } });
            else router.push({ pathname: '/publish/[id]', params: { id: t.id, file: e.file } });
          }}
        />
      </View>

      {edit && (
        <TrackInfoSheet
          track={t}
          visible
          heading="Готовый трек"
          value={{ title, cover: e.cover }}
          onSave={(v) => updateExport(t.id, e.file, { title: v.title, cover: v.cover })}
          onClose={() => setEdit(false)}
        />
      )}
    </SafeAreaView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing[4] },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: GUTTER,
    paddingVertical: spacing[2],
  },
  body: { flex: 1, paddingHorizontal: GUTTER, alignItems: 'center', justifyContent: 'space-evenly' },
  art: {
    borderRadius: 18,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#161616',
  },
  grab: { alignItems: 'center', paddingBottom: spacing[1] },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#EDEBE633' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], alignSelf: 'stretch' },
  times: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing[8] },
  play: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: studio.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
