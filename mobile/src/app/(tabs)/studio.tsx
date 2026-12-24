import { router } from 'expo-router';
import { Disc3, Play, Plus } from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/AppHeader';
import { BOTTOM_SPACE } from '@/components/TabBar';
import { TrackRow } from '@/components/TrackRow';
import { Glass, glass } from '@/components/Glass';
import { Mask } from '@/components/Mask';
import { SectionLabel, Tape } from '@/components/ui';
import { CARD_BG, PresetArt, type ArtKind } from '@/components/PresetArt';
import { DJ_ENABLED } from '@/lib/features';
import { coverUri } from '@/lib/files';
import { GOALS, presetById } from '@/lib/presets';
import { effectiveMix, useStore } from '@/lib/store';
import { deleteTrack } from '@/lib/trash';
import { pickAndProcess } from '@/lib/upload';
import { timeAgo } from '@/lib/format';
import { GUTTER, spacing, studio, type } from '@/theme';

import { stem } from '@/theme/tokens';
import { Vinyl } from '@/components/Vinyl';

/** Where each goal sits (two columns, tall and short cards alternate) and its color. */
const GOAL_CARDS: { goal: number; kind: ArtKind; color: string; col: 0 | 1; tall: boolean }[] = [
  { goal: 0, kind: 'beat', color: stem.drums, col: 0, tall: true },
  { goal: 1, kind: 'minus', color: stem.bass, col: 0, tall: false },
  { goal: 2, kind: 'acapella', color: stem.vocals, col: 1, tall: false },
  { goal: 3, kind: 'nodrums', color: stem.other, col: 1, tall: true },
];

export default function Studio() {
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
            <Vinyl size={112} mix={effectiveMix(last)} cover={coverUri(last)} logo />
            {last.bpm ? <Tape label={`${Math.round(last.bpm)} BPM`} red rotate={4} style={styles.bpmTape} /> : null}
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
          // «Разбери трек» box from the concept: a paper frame, the mask peeking in from the corner.
          <Pressable accessibilityRole="button" accessibilityLabel="Разбери трек: загрузить файл" onPress={() => pickAndProcess()}>
            <View style={styles.drop}>
              <View style={styles.dropMask} pointerEvents="none">
                <Mask width={118} cable={false} />
              </View>
              <Text style={[type.display, { fontSize: 34, lineHeight: 36, maxWidth: '62%' }]}>Разбери трек</Text>
              <Text style={[type.caption, { fontSize: 12, maxWidth: '58%' }]}>Вокал, ударные, бас и остальное отдельно</Text>
              <View style={styles.dropBtn}>
                <Plus size={14} color={studio.onPrimary} strokeWidth={3} />
                <Text style={[type.button, { color: studio.onPrimary }]}>Загрузить</Text>
              </View>
              <Tape label="за минуту" red rotate={-3} style={styles.dropTape} />
            </View>
          </Pressable>
        )}

        {/* Cards in two columns of different heights; each has its stem color, a shape and its echo. */}
        <View style={{ marginTop: spacing[6], gap: 10 }}>
          <SectionLabel>Что сделать с треком</SectionLabel>
          <View style={styles.grid}>
            {[0, 1].map((col) => (
              <View key={col} style={styles.col}>
                {GOAL_CARDS.filter((c) => c.col === col).map((c) => {
                  const g = GOALS[c.goal];
                  return (
                    <Pressable
                      key={g.title}
                      accessibilityRole="button"
                      accessibilityLabel={`${g.title}: ${g.sub}`}
                      accessibilityHint="Выбрать файл"
                      onPress={() => pickAndProcess(g.preset === 'nodrums' ? null : g.preset)}
                      style={({ pressed }) => [
                        styles.goal,
                        { borderColor: c.color },
                        { height: c.tall ? 196 : 104, transform: [{ scale: pressed ? 0.97 : 1 }] },
                      ]}
                    >
                      <View style={styles.goalArt}>
                        <PresetArt
                          kind={c.kind}
                          color={c.color}
                          width={c.tall ? 164 : 92}
                          height={c.tall ? 136 : 104}
                          scale={c.tall ? 1 : 0.56}
                          right={!c.tall}
                        />
                      </View>
                      <View style={{ gap: 2 }}>
                        <Text numberOfLines={1} style={[type.tab, { fontSize: 18, letterSpacing: 0, color: studio.textPrimary }]}>
                          {g.title}
                        </Text>
                        <Text style={[type.caption, { fontSize: 12, maxWidth: c.tall ? undefined : '52%' }]}>{g.sub}</Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>
        </View>

        {/* DJ is hidden for the beta (lib/features.ts): the card stays as a «Скоро» teaser that opens nothing. */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={DJ_ENABLED ? 'DJ-пульт: две деки, сведение готовых треков' : 'DJ-пульт, скоро появится'}
          accessibilityState={{ disabled: !DJ_ENABLED }}
          disabled={!DJ_ENABLED}
          onPress={() => router.push('/dj')}
          style={({ pressed }) => ({ marginTop: spacing[2], transform: [{ scale: pressed ? 0.98 : 1 }] })}
        >
          <View style={[styles.dj, !DJ_ENABLED && styles.djSoon]}>
            <Disc3 size={28} color={DJ_ENABLED ? studio.textPrimary : studio.textSecondary} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[type.tab, { fontSize: 18, letterSpacing: 0, color: DJ_ENABLED ? studio.textPrimary : studio.textSecondary }]}>
                DJ-пульт
              </Text>
              <Text style={[type.caption, { fontSize: 12 }]}>
                {!DJ_ENABLED
                  ? 'Две деки, стемы и запись сетов. Скоро в приложении'
                  : done.length >= 2
                    ? 'Две деки, стемы, лупы и кроссфейдер'
                    : 'Сначала раздели хотя бы один трек'}
              </Text>
            </View>
            {DJ_ENABLED ? (
              <Play size={14} color={studio.textPrimary} fill={studio.textPrimary} />
            ) : (
              <Tape label="Скоро" red size={11} rotate={3} />
            )}
          </View>
        </Pressable>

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
              <TrackRow key={t.id} track={t} onDelete={() => deleteTrack(t)} />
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
    borderRadius: 6,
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
    borderWidth: 1.5,
    borderColor: studio.textPrimary,
  },
  bpmTape: { position: 'absolute', left: spacing[4] + 60, top: spacing[4] + 82 },
  drop: {
    marginTop: 18,
    borderWidth: 2,
    borderColor: studio.textPrimary,
    padding: 16,
    gap: 10,
    overflow: 'hidden',
    backgroundColor: studio.backgroundBody,
  },
  dropMask: { position: 'absolute', right: -14, top: -4, transform: [{ rotate: '8deg' }] },
  dropBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: studio.primary,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 999,
  },
  dropTape: { position: 'absolute', right: 12, bottom: 14 },
  grid: { flexDirection: 'row', gap: spacing[2] },
  col: { flex: 1, gap: spacing[2] },
  goal: { borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: studio.outline, backgroundColor: CARD_BG, overflow: 'hidden' },
  goalArt: { position: 'absolute', right: 0, bottom: 0 },
  dj: {
    borderRadius: 6,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderWidth: 2,
    borderColor: studio.textPrimary,
    backgroundColor: CARD_BG,
  },
  djSoon: { borderColor: studio.outline, borderStyle: 'dashed' },
});
