import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/AppHeader';
import { TrackRow } from '@/components/TrackRow';
import { PillButton } from '@/components/ui';
import { stopTracking } from '@/lib/jobs';
import { useStore, type Track } from '@/lib/store';
import { pickAndProcess } from '@/lib/upload';
import { GUTTER, spacing, studio, type } from '@/theme';

type TabId = 'ready' | 'drafts' | 'sources';

const TABS: { id: TabId; label: string; note: string; filter: (t: Track) => boolean }[] = [
  {
    id: 'ready',
    label: 'Готовые',
    note: 'Сохранённые файлы. Долгое нажатие: удалить.',
    filter: () => false, // Filled by export (MP3/WAV) in the next step.
  },
  {
    id: 'drafts',
    label: 'Черновики',
    note: 'Миксы, которые ты настроил, но ещё не сохранил в файл.',
    filter: (t) => t.status === 'done',
  },
  {
    id: 'sources',
    label: 'Исходники',
    note: 'Загруженные треки, разложенные на 4 дорожки. В Free хранятся 7 дней.',
    filter: () => true,
  },
];

export default function Library() {
  const tracks = useStore((s) => s.tracks);
  const removeTrack = useStore((s) => s.removeTrack);
  const [tab, setTab] = useState<TabId>('drafts');
  const current = TABS.find((x) => x.id === tab)!;
  const items = tracks.filter(current.filter);

  const confirmDelete = (t: Track) =>
    Alert.alert('Удалить трек?', `«${t.title}» и его дорожки удалятся с устройства.`, [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Удалить',
        style: 'destructive',
        onPress: () => {
          stopTracking(t.id);
          removeTrack(t.id);
        },
      },
    ]);

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: GUTTER, paddingTop: spacing[2] }}>
        <AppHeader title="Медиатека" />
        <View accessibilityRole="tablist" style={styles.tabs}>
          {TABS.map((x) => {
            const on = x.id === tab;
            return (
              <Pressable
                key={x.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => setTab(x.id)}
                style={[styles.tab, { borderBottomColor: on ? studio.primary : 'transparent' }]}
              >
                <Text style={[type.tab, { color: on ? studio.textStrong : studio.textSecondary }]}>{x.label}</Text>
                <Text style={[type.mono, { fontSize: 10 }]}>{tracks.filter(x.filter).length}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={[type.caption, { fontSize: 12, marginTop: 10 }]}>{current.note}</Text>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: GUTTER, paddingBottom: spacing[8] }}>
        {items.map((t) => (
          <TrackRow key={t.id} track={t} onLongPress={() => confirmDelete(t)} />
        ))}
        {items.length === 0 && (
          <View style={styles.empty}>
            <Text style={[type.title, { fontSize: 22, textAlign: 'center' }]}>
              {tab === 'ready' ? 'Пока нет сохранённых файлов' : 'Здесь пусто'}
            </Text>
            <Text style={[type.caption, { textAlign: 'center' }]}>
              {tab === 'ready'
                ? 'Открой трек и нажми «Сохранить», чтобы получить MP3 или WAV.'
                : 'Загрузи трек, и он появится здесь.'}
            </Text>
            {tab !== 'ready' && <PillButton label="Загрузить трек" onPress={() => pickAndProcess()} />}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  tabs: {
    flexDirection: 'row',
    marginTop: spacing[4],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: studio.hairline,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderBottomWidth: 2,
    marginBottom: -1,
  },
  empty: { alignItems: 'center', gap: spacing[3], paddingTop: spacing[12] },
});
