import { router } from 'expo-router';
import { Play } from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/AppHeader';
import { BOTTOM_SPACE } from '@/components/TabBar';
import { TrackRow } from '@/components/TrackRow';
import { Glass, glass } from '@/components/Glass';
import { SectionLabel } from '@/components/ui';
import { Vinyl } from '@/components/Vinyl';
import { coverUri } from '@/lib/files';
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
          >
            <Glass strong glow style={styles.continue}>
            <Vinyl size={112} mix={effectiveMix(last)} cover={coverUri(last)} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={type.label}>Продолжить</Text>
              <Text numberOfLines={2} style={[type.title, { fontSize: 24, lineHeight: 28 }]}>
                {last.title}
              </Text>
              <Text style={[type.caption, { fontSize: 12 }]}>
                {last.preset ? presetById(last.preset).label : 'Свой микс'} · {timeAgo(last.updatedAt)}
              </Text>
              <View style={styles.openPill}>
                <Play size={12} color={studio.textPrimary} fill={studio.textPrimary} />
                <Text style={[type.button, { color: studio.textPrimary }]}>Открыть</Text>
              </View>
            </View>
            </Glass>
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" onPress={() => pickAndProcess()}>
            <Glass strong glow style={styles.continue}>
            <Vinyl size={112} mix={{ vocals: 1, drums: 1, bass: 1, other: 1 }} />
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={type.label}>Начни здесь</Text>
              <Text style={[type.title, { fontSize: 24, lineHeight: 28 }]}>Загрузи свой трек</Text>
              <Text style={[type.caption, { fontSize: 12 }]}>Через минуту разложим его на вокал, ударные, бас и остальное.</Text>
            </View>
            </Glass>
          </Pressable>
        )}

        {/* Each card shows its result as a small record: the label keeps only the stems that stay. */}
        <View style={{ marginTop: spacing[6], gap: 10 }}>
          <SectionLabel>Что сделать с треком</SectionLabel>
          <View style={styles.grid}>
            {GOALS.map((g) => (
              <Pressable
                key={g.title}
                accessibilityRole="button"
                accessibilityLabel={`${g.title}: ${g.sub}`}
                accessibilityHint="Выбрать файл"
                onPress={() => pickAndProcess(g.preset === 'nodrums' ? null : g.preset)}
                style={({ pressed }) => [styles.goalWrap, { transform: [{ scale: pressed ? 0.97 : 1 }] }]}
              >
                <Glass style={styles.goal}>
                  <Vinyl size={64} mix={g.mix} glow={false} />
                  <View style={{ gap: 2 }}>
                    <Text style={[type.tab, { fontSize: 18, letterSpacing: 1, color: studio.textPrimary }]}>{g.title}</Text>
                    <Text style={[type.caption, { fontSize: 12 }]}>{g.sub}</Text>
                  </View>
                </Glass>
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
  content: { paddingHorizontal: GUTTER, paddingTop: spacing[2], paddingBottom: BOTTOM_SPACE },
  continue: {
    marginTop: 18,
    borderRadius: 22,
    padding: spacing[4],
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[4],
  },
  openPill: {
    alignSelf: 'flex-start',
    marginTop: spacing[2],
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    paddingVertical: 9,
    paddingLeft: 12,
    paddingRight: 16,
    borderRadius: 999,
    // Already on a glass card, so a tinted pill instead of a second blur layer.
    backgroundColor: glass.fillStrong,
    borderWidth: 1,
    borderColor: glass.borderStrong,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  goalWrap: { flexBasis: '48%', flexGrow: 1 },
  goal: { borderRadius: 22, padding: 14, gap: 12 },
});
