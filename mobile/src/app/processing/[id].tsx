import { router, useLocalSearchParams } from 'expo-router';
import { ChevronDown } from 'lucide-react-native';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ProgressRing } from '@/components/ProgressRing';
import { useTopInset } from '@/components/useTopInset';
import { IconButton, PillButton } from '@/components/ui';
import { Vinyl } from '@/components/Vinyl';
import { cancelJob } from '@/lib/api';
import { deleteTrackFiles } from '@/lib/files';
import { stopTracking } from '@/lib/jobs';
import { useStore } from '@/lib/store';
import { GUTTER, spacing, stem, STEM_LABEL, STEM_ORDER, studio, type } from '@/theme';

export default function Processing() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const track = useStore((s) => s.tracks.find((t) => t.id === id));
  const removeTrack = useStore((s) => s.removeTrack);
  const topInset = useTopInset();

  // Done: go straight to the track screen.
  useEffect(() => {
    if (track?.status === 'done') router.replace({ pathname: '/track/[id]', params: { id: track.id } });
  }, [track?.status, track?.id]);

  if (!track) return null;

  const failed = track.status === 'failed';
  const pct = Math.round(track.progress * 100);
  const ready = new Set(track.stemsReady);
  const runningStem = STEM_ORDER.find((s) => !ready.has(s));
  const labelMix = Object.fromEntries(STEM_ORDER.map((s) => [s, ready.has(s) ? 1 : 0])) as Record<
    (typeof STEM_ORDER)[number],
    number
  >;

  const cancel = () => {
    stopTracking(track.id);
    if (track.jobId) void cancelJob(track.jobId);
    deleteTrackFiles(track);
    removeTrack(track.id);
    router.back();
  };

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={{ flex: 1, paddingHorizontal: GUTTER, paddingTop: topInset }}>
      <View style={styles.top}>
        <IconButton label="Свернуть, обработка продолжится" onPress={() => router.back()}>
          <ChevronDown size={18} color={studio.textPrimary} />
        </IconButton>
        <Text style={type.label}>Обработка</Text>
        <View style={{ width: 44 }} />
      </View>

      <View style={{ alignItems: 'center', marginTop: 22 }}>
        {/* The neon line runs right along the record's edge (user asked, 2026-11-09). */}
        <ProgressRing size={240} progress={track.progress} failed={failed}>
          <Vinyl size={220} mix={labelMix} playing={!failed} glow={false} />
        </ProgressRing>
      </View>

      <View style={{ alignItems: 'center', marginTop: spacing[5] }}>
        <Text style={[type.tab, { fontSize: 18, letterSpacing: 2, color: studio.textPrimary }]}>
          {failed ? 'Не получилось' : track.stage}
        </Text>
        {!failed && <Text style={[type.num, { fontSize: 22, marginTop: 4 }]}>{pct}%</Text>}
        <Text numberOfLines={2} style={[type.mono, { marginTop: spacing[2], textAlign: 'center' }]}>
          {failed ? track.error ?? 'Попробуй другой файл' : track.title}
        </Text>
      </View>

      <View style={styles.list}>
        {STEM_ORDER.map((s) => {
          const done = ready.has(s);
          const running = !failed && s === runningStem && track.status === 'running';
          return (
            <View key={s} style={styles.row}>
              <View
                style={[
                  styles.dot,
                  done || running
                    ? { backgroundColor: stem[s], shadowColor: stem[s], shadowOpacity: 0.9, shadowRadius: 8 }
                    : { borderWidth: 1, borderColor: '#FFFFFF40' },
                ]}
              />
              <Text style={[type.bodyStrong, { flex: 1 }]}>{STEM_LABEL[s]}</Text>
              <Text style={[type.mono, done && { color: studio.textPrimary }]}>
                {done ? 'готово' : running ? 'в работе' : 'в очереди'}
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
        <PillButton label="Свернуть" onPress={() => router.back()} style={{ flex: 2 }} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: spacing[2] },
  list: { marginTop: 22, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: studio.hairline },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: studio.hairline,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  actions: { flexDirection: 'row', gap: spacing[2], paddingBottom: spacing[4] },
});
