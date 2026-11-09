import { router } from 'expo-router';
import { Play } from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/AppHeader';
import { TrackRow } from '@/components/TrackRow';
import { SectionLabel, StemDots } from '@/components/ui';
import { Vinyl } from '@/components/Vinyl';
import { GOALS, presetById } from '@/lib/presets';
import { effectiveMix, useStore } from '@/lib/store';
import { pickAndProcess } from '@/lib/upload';
import { timeAgo } from '@/lib/format';
import { GUTTER, spacing, studio, type } from '@/theme';

export default function Home() {
  const tracks = useStore((s) => s.tracks);
  const done = tracks.filter((t) => t.status === 'done');
  const last = done[0];

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.content}>
        <AppHeader />

        {last ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/track/[id]', params: { id: last.id } })}
            style={styles.continue}
          >
            <Vinyl size={112} mix={effectiveMix(last)} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={type.label}>Продолжить</Text>
              <Text numberOfLines={2} style={[type.title, { fontSize: 24, lineHeight: 28 }]}>
                {last.title}
              </Text>
              <Text style={[type.caption, { fontSize: 12 }]}>
                {last.preset ? presetById(last.preset).label : 'Свой микс'} · {timeAgo(last.updatedAt)}
              </Text>
              <View style={styles.openPill}>
                <Play size={12} color={studio.onPrimary} fill={studio.onPrimary} />
                <Text style={[type.button, { color: studio.onPrimary }]}>Открыть</Text>
              </View>
            </View>
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" onPress={() => pickAndProcess()} style={styles.continue}>
            <Vinyl size={112} mix={{ vocals: 1, drums: 1, bass: 1, other: 1 }} />
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={type.label}>Начни здесь</Text>
              <Text style={[type.title, { fontSize: 24, lineHeight: 28 }]}>Загрузи свой трек</Text>
              <Text style={[type.caption, { fontSize: 12 }]}>Через минуту разложим его на вокал, ударные, бас и остальное.</Text>
            </View>
          </Pressable>
        )}

        <View style={{ marginTop: spacing[6], gap: 10 }}>
          <SectionLabel>Что делаем из нового трека?</SectionLabel>
          <View style={styles.grid}>
            {GOALS.map((g) => (
              <Pressable
                key={g.title}
                accessibilityRole="button"
                accessibilityHint="Выбрать файл"
                onPress={() => pickAndProcess(g.preset === 'nodrums' ? null : g.preset)}
                style={({ pressed }) => [styles.goal, pressed && { backgroundColor: studio.hairline }]}
              >
                <StemDots mix={g.mix} />
                <View style={{ gap: 2 }}>
                  <Text style={[type.tab, { fontSize: 17, letterSpacing: 1, color: studio.textPrimary }]}>{g.title}</Text>
                  <Text style={[type.caption, { fontSize: 12 }]}>{g.sub}</Text>
                </View>
              </Pressable>
            ))}
          </View>
        </View>

        {done.length > 0 && (
          <View style={{ marginTop: spacing[6] }}>
            <SectionLabel
              right={
                <Pressable accessibilityRole="link" onPress={() => router.push('/library')} hitSlop={8}>
                  <Text style={[type.mono, { fontSize: 11, color: studio.textPrimary }]}>Все · {tracks.length}</Text>
                </Pressable>
              }
            >
              Недавние
            </SectionLabel>
            {done.slice(1, 4).map((t) => (
              <TrackRow key={t.id} track={t} />
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: GUTTER, paddingTop: spacing[2], paddingBottom: spacing[8] },
  continue: {
    marginTop: 18,
    borderWidth: 1,
    borderColor: studio.hairline,
    borderRadius: 22,
    padding: spacing[4],
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[4],
    overflow: 'hidden',
  },
  openPill: {
    alignSelf: 'flex-start',
    marginTop: spacing[2],
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    backgroundColor: studio.primary,
    paddingVertical: 9,
    paddingLeft: 12,
    paddingRight: 16,
    borderRadius: 999,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  goal: {
    flexBasis: '48%',
    flexGrow: 1,
    borderWidth: 1,
    borderColor: '#FFFFFF1F',
    borderRadius: 18,
    padding: 14,
    gap: 10,
  },
});
