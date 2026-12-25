import { router, useLocalSearchParams } from 'expo-router';
import { Check } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Animated, BackHandler, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { SplitWave } from '@/components/SplitWave';
import { useDragToClose } from '@/components/useDragToClose';
import { useTopInset } from '@/components/useTopInset';
import { PillButton } from '@/components/ui';
import { cancelJob } from '@/lib/api';
import { deleteTrackFiles, sourceUri } from '@/lib/files';
import { resplit, stopTracking } from '@/lib/jobs';
import { useStore } from '@/lib/store';
import { formatTime } from '@/lib/player';
import { GUTTER, spacing, stem, STEM_LABEL, STEM_ORDER, studio, type } from '@/theme';

/** The concept's steps, for when the server sends no stage text. */
const STEPS: [number, string][] = [
  [0, 'Слушаем трек'],
  [15, 'Отделяем вокал'],
  [40, 'Достаём ударные'],
  [65, 'Вытаскиваем бас'],
  [85, 'Собираем остальное'],
  [100, 'Готово'],
];
const stepFor = (pct: number) => STEPS.filter(([at]) => pct >= at).pop()?.[1] ?? STEPS[0][1];

export default function Processing() {
  // then=studio: a beat taken from «Сцена» with «Записать на этот бит» opens in the Studio when ready.
  const { id, then } = useLocalSearchParams<{ id: string; then?: string }>();
  const track = useStore((s) => s.tracks.find((t) => t.id === id));
  const removeTrack = useStore((s) => s.removeTrack);
  const topInset = useTopInset();
  const insets = useSafeAreaInsets();
  const { height: screenH } = useWindowDimensions();
  const [retrying, setRetrying] = useState(false);

  // A sheet that stops below the status bar (user, 2026-12-24): slides up on open, and closes by
  // pulling the top strip (grabber + title) down, by tapping the dimmed strip above, or with «Свернуть».
  // Closing only hides the screen: the split keeps going and shows in the mini-player.
  // Transforms and opacity only (Reanimated/Fabric rule: never animate layout props).
  const [enter] = useState(() => new Animated.Value(0));
  const closing = useRef(false);
  useEffect(() => {
    Animated.timing(enter, { toValue: 1, duration: 260, useNativeDriver: true }).start();
  }, [enter]);
  const collapse = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    Animated.timing(enter, { toValue: 0, duration: 200, useNativeDriver: true }).start(() => router.back());
  }, [enter]);
  const drag = useDragToClose(() => {
    closing.current = true;
    router.back();
  });
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      collapse();
      return true;
    });
    return () => sub.remove();
  }, [collapse]);

  // Done: go straight to the track screen.
  useEffect(() => {
    if (track?.status !== 'done') return;
    // Split from the player but it did not work out: back to the player, which says why calmly.
    if (track.plain) router.back();
    else if (then === 'studio') router.replace({ pathname: '/studio/[id]', params: { id: track.id } });
    else router.replace({ pathname: '/track/[id]', params: { id: track.id } });
  }, [track?.status, track?.id, track?.plain, then]);

  // Never a blank black screen (user report, 2026-11-28): say what happened and offer a way out.
  if (!track) {
    return (
      <SafeAreaView style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: GUTTER }}>
        <Text style={type.title}>Трек не найден</Text>
        <Text style={[type.caption, { textAlign: 'center' }]}>Он мог быть удалён. Новые треки лежат в Медиатеке.</Text>
        <PillButton label="В Медиатеку" onPress={() => router.replace('/library')} />
      </SafeAreaView>
    );
  }

  const failed = track.status === 'failed';
  const pct = Number.isFinite(track.progress) ? Math.round(track.progress * 100) : 0;
  const ready = new Set(track.stemsReady);

  // A failed upload (server away, lost job, expired sign-in) can go again from the copy on the phone.
  const canRetry = failed && !!sourceUri(track);
  const retry = async () => {
    setRetrying(true);
    try {
      await resplit(track.id);
    } catch (e) {
      Alert.alert('Не получилось', (e as Error).message);
    } finally {
      setRetrying(false);
    }
  };

  const cancel = () => {
    stopTracking(track.id);
    if (track.jobId) void cancelJob(track.jobId);
    deleteTrackFiles(track);
    removeTrack(track.id);
    collapse();
  };

  const sheetTop = topInset + spacing[3];
  return (
    <View style={{ flex: 1 }}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: enter }]} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Свернуть, обработка продолжится"
        onPress={collapse}
        style={{ height: sheetTop }}
      />
      <Animated.View
        style={[
          { flex: 1 },
          { transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [screenH, 0] }) }] },
        ]}
      >
      <Animated.View accessibilityViewIsModal style={[styles.sheet, drag.style]}>
      <SafeAreaView edges={['left', 'right']} style={{ flex: 1, paddingHorizontal: GUTTER, paddingBottom: insets.bottom }}>
      {/* Grabber + title: pull down from here to close (the wave and buttons below keep their taps). */}
      <View {...drag.handlers} accessibilityHint="Потяни вниз, чтобы свернуть" style={styles.top}>
        <View style={styles.handle} />
        <Text style={[type.tab, { letterSpacing: 0, color: studio.textPrimary, marginTop: 14 }]}>Разделяем</Text>
      </View>

      {/* Concept: the title, one white wave that splits into the 4 stem waves behind the progress
          line, then the big percent and the current step. */}
      <View style={{ marginTop: 20, gap: 4 }}>
        <Text numberOfLines={2} style={[type.display, { fontSize: 30, lineHeight: 34 }]}>
          {track.title}
        </Text>
        <Text style={[type.caption, { fontSize: 12 }]}>
          {track.sourceName}
          {track.duration ? ` · ${formatTime(track.duration)}` : ''}
        </Text>
      </View>

      <View style={{ flex: 1, minHeight: 160, maxHeight: 280, justifyContent: 'center', marginTop: spacing[4] }}>
        <SplitWave progress={failed ? 0 : track.progress} height={220} seed={track.id} failed={failed} />
      </View>

      <View style={styles.status}>
        <Text style={[type.display, { fontSize: 44, lineHeight: 50 }]}>{failed ? '×' : `${pct}%`}</Text>
        <Text numberOfLines={2} style={[type.caption, { flex: 1, textAlign: 'right', fontSize: 13 }]}>
          {failed ? (track.error ?? 'Не получилось. Попробуй другой файл') : track.stage || stepFor(pct)}
        </Text>
      </View>

      {/* Which stems are ready: names in their colors, dim until done. */}
      <View style={styles.stems}>
        {STEM_ORDER.map((s) => {
          const ok = ready.has(s);
          return (
            <View key={s} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              {ok ? <Check size={12} color={stem[s]} strokeWidth={3} /> : null}
              <Text style={[type.tab, { fontSize: 12, letterSpacing: 0, color: ok ? stem[s] : studio.textMuted }]}>
                {STEM_LABEL[s]}
              </Text>
            </View>
          );
        })}
      </View>

      <View style={{ flex: 1 }} />
      <Text style={[type.caption, { textAlign: 'center', marginBottom: spacing[3] }]}>
        Можно свернуть: обработка продолжится, прогресс виден внизу экрана.
      </Text>
      <View style={styles.actions}>
        <PillButton label={failed ? 'Удалить' : 'Отменить'} variant="outline" onPress={cancel} style={{ flex: 1 }} />
        {canRetry ? (
          <PillButton label={retrying ? 'Отправляю…' : 'Попробовать снова'} disabled={retrying} onPress={() => void retry()} style={{ flex: 2 }} />
        ) : (
          <PillButton label="Свернуть" onPress={collapse} style={{ flex: 2 }} />
        )}
      </View>
      </SafeAreaView>
      </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: '#0A0A0AB3' },
  sheet: {
    flex: 1,
    // Same black as the wave and buttons paint behind themselves, so they sit in the sheet seamlessly.
    backgroundColor: studio.backgroundBody,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderTopColor: '#FFFFFF2E',
    overflow: 'hidden',
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: '#FFFFFF40' },
  // Tall touch strip so the pull is easy to start from the top of the sheet.
  top: { alignItems: 'center', paddingTop: 10, paddingBottom: spacing[3] },
  status: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing[3] },
  stems: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing[3], marginBottom: spacing[4] },
  actions: { flexDirection: 'row', gap: spacing[2], paddingBottom: spacing[4] },
});
