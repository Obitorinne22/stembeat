import { router, useLocalSearchParams } from 'expo-router';
import { Check } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { SplitWave } from '@/components/SplitWave';
import { Grabber } from '@/components/Grabber';
import { PullScreen, PullStrip, usePull } from '@/components/pull';
import { useTopInset } from '@/components/useTopInset';
import { PillButton } from '@/components/ui';
import { cancelJob } from '@/lib/api';
import { cancelLocalSplit } from '@/lib/localSplit';
import { deleteTrackFiles, sourceUri } from '@/lib/files';
import { resplit, stopTracking } from '@/lib/jobs';
import { useStore } from '@/lib/store';
import { formatTime } from '@/lib/player';
import { GUTTER, spacing, stem, STEM_LABEL, STEM_ORDER, studio, type, themed } from '@/theme';
import { tr, trServer } from '@/lib/i18n';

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
  const updateTrack = useStore((s) => s.updateTrack);
  const topInset = useTopInset();
  const insets = useSafeAreaInsets();
  const [retrying, setRetrying] = useState(false);

  // A sheet that stops below the status bar (user, 2026-12-24): pull the grabber strip down, tap the
  // strip above it or press «Свернуть». Closing only hides it, the split keeps going.
  const pull = usePull();
  const collapse = pull.close;
  const leaving = pull.leaving;

  // Done: go straight to the track screen.
  useEffect(() => {
    if (track?.status !== 'done') return;
    // Already sliding away (pulled down, «Свернуть», «Отменить»): it goes back by itself. Navigating
    // here too went back twice and closed the player under it as well.
    if (leaving()) return;
    // Split from the player but it did not work out: back to the player, which says why calmly.
    if (track.plain) collapse();
    else if (then === 'studio') router.replace({ pathname: '/studio/[id]', params: { id: track.id } });
    else router.replace({ pathname: '/track/[id]', params: { id: track.id } });
  }, [track?.status, track?.id, track?.plain, then, leaving, collapse]);

  // Never a blank black screen (user report, 2026-11-28): say what happened and offer a way out.
  if (!track) {
    return (
      <PullScreen pull={pull} style={{ alignItems: 'center', justifyContent: 'center', gap: 16, padding: GUTTER }}>
        <Text style={type.title}>{tr('Трек не найден')}</Text>
        <Text style={[type.caption, { textAlign: 'center' }]}>{tr('Он мог быть удалён. Новые треки лежат в Медиатеке.')}</Text>
        <PillButton label={tr('В Медиатеку')} onPress={() => router.replace('/library')} />
      </PullScreen>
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
      Alert.alert(tr('Не получилось'), (e as Error).message);
    } finally {
      setRetrying(false);
    }
  };

  const cancel = () => {
    // First: the screen is leaving, so the «done» below does not navigate a second time.
    collapse();
    stopTracking(track.id);
    if (track.jobId) void cancelJob(track.jobId).catch(() => {});
    cancelLocalSplit(track.id);
    if (track.plain) {
      // Split from the player: stop the split only. The track stays in Медиатека and keeps playing
      // (before, «Отменить» deleted the song and its file while it played).
      updateTrack(track.id, { status: 'done', progress: 1, stage: '', jobId: null, stemsReady: [], error: null, splitError: null });
    } else {
      deleteTrackFiles(track);
      removeTrack(track.id);
    }
  };

  return (
    <PullScreen pull={pull} top={topInset + spacing[3]}>
      <SafeAreaView edges={['left', 'right']} style={{ flex: 1, paddingHorizontal: GUTTER, paddingBottom: insets.bottom }}>
      {/* Grabber + title: pull down from here to close (the wave and buttons below keep their taps). */}
      <PullStrip pull={pull} style={styles.top}>
        <Grabber label={tr('Свернуть, обработка продолжится')} onClose={collapse} />
        <Text style={[type.tab, { letterSpacing: 0, color: studio.textPrimary, marginTop: 8 }]}>{tr('Разделяем')}</Text>
      </PullStrip>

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
          {failed ? (track.error ? trServer(track.error) : tr('Не получилось. Попробуй другой файл')) : trServer(track.stage) || tr(stepFor(pct))}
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
        {tr('Можно свернуть: обработка продолжится, прогресс виден внизу экрана.')}
      </Text>
      <View style={styles.actions}>
        <PillButton label={failed ? tr('Удалить') : tr('Отменить')} variant="outline" onPress={cancel} style={{ flex: 1 }} />
        {canRetry ? (
          <PillButton label={retrying ? tr('Отправляю…') : tr('Попробовать снова')} disabled={retrying} onPress={() => void retry()} style={{ flex: 2 }} />
        ) : (
          <PillButton label={tr('Свернуть')} onPress={collapse} style={{ flex: 2 }} />
        )}
      </View>
      </SafeAreaView>
    </PullScreen>
  );
}

const styles = themed(() => StyleSheet.create({
  // Tall touch strip so the pull is easy to start from the top of the sheet.
  top: { alignItems: 'center', paddingTop: 10, paddingBottom: spacing[3] },
  status: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing[3] },
  stems: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing[3], marginBottom: spacing[4] },
  actions: { flexDirection: 'row', gap: spacing[2], paddingBottom: spacing[4] },
}));
