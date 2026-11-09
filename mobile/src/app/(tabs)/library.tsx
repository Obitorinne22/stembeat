import { Heart, Share2 } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/AppHeader';
import { BOTTOM_SPACE } from '@/components/TabBar';
import { TrackRow } from '@/components/TrackRow';
import { PillButton } from '@/components/ui';
import { deleteTrackFiles, exportUri, shareFile } from '@/lib/files';
import { timeAgo } from '@/lib/format';
import { stopTracking } from '@/lib/jobs';
import { useStore, type Track, type TrackExport } from '@/lib/store';
import { pickAndProcess } from '@/lib/upload';
import { GUTTER, spacing, studio, type } from '@/theme';

type TabId = 'ready' | 'drafts' | 'sources' | 'liked';

const TABS: { id: TabId; label: string; note: string; filter: (t: Track) => boolean }[] = [
  {
    id: 'ready',
    label: 'Готовые',
    note: 'Сохранённые MP3 и WAV. Нажми, чтобы отправить или сохранить в Файлы.',
    filter: (t) => (t.exports?.length ?? 0) > 0,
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
  {
    id: 'liked',
    label: '♥',
    note: 'Треки, которые тебе понравились. Сердечко на экране трека.',
    filter: (t) => !!t.liked,
  },
];

export default function Library() {
  const tracks = useStore((s) => s.tracks);
  const removeTrack = useStore((s) => s.removeTrack);
  const [tab, setTab] = useState<TabId>('drafts');
  const current = TABS.find((x) => x.id === tab)!;
  const items = tracks.filter(current.filter);
  const exportsList = tracks.flatMap((t) => (t.exports ?? []).map((e) => ({ t, e }))).sort((a, b) => b.e.at - a.e.at);
  const count = (x: (typeof TABS)[number]) => (x.id === 'ready' ? exportsList.length : tracks.filter(x.filter).length);

  const confirmDelete = (t: Track) =>
    Alert.alert('Удалить трек?', `«${t.title}» и его дорожки удалятся с устройства.`, [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Удалить',
        style: 'destructive',
        onPress: () => {
          stopTracking(t.id);
          deleteTrackFiles(t);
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
                accessibilityLabel={x.id === 'liked' ? 'Понравившиеся' : x.label}
                onPress={() => setTab(x.id)}
                style={[
                  styles.tab,
                  x.id === 'liked' && { flex: 0, minWidth: 52, paddingHorizontal: 8 },
                  { borderBottomColor: on ? studio.primary : 'transparent' },
                ]}
              >
                {x.id === 'liked' ? (
                  <Heart
                    size={16}
                    color={on ? studio.textStrong : studio.textSecondary}
                    fill={on ? studio.textStrong : 'transparent'}
                  />
                ) : (
                  <Text
                    numberOfLines={1}
                    style={[type.tab, { fontSize: 13, letterSpacing: 1, color: on ? studio.textStrong : studio.textSecondary }]}
                  >
                    {x.label}
                  </Text>
                )}
                <Text style={[type.mono, { fontSize: 10 }]}>{count(x)}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={[type.caption, { fontSize: 12, marginTop: 10 }]}>{current.note}</Text>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: GUTTER, paddingBottom: BOTTOM_SPACE }}>
        {tab === 'ready'
          ? exportsList.map(({ t, e }) => <ExportRow key={e.file} track={t} item={e} />)
          : items.map((t) => <TrackRow key={t.id} track={t} onLongPress={() => confirmDelete(t)} />)}
        {(tab === 'ready' ? exportsList.length === 0 : items.length === 0) && (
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

function ExportRow({ track, item }: { track: Track; item: TrackExport }) {
  const share = async () => {
    const uri = exportUri(item);
    if (!uri) return Alert.alert('Файл не найден', 'Сохрани трек ещё раз.');
    try {
      await shareFile(uri, item.format);
    } catch (e) {
      Alert.alert('Не получилось', (e as Error).message);
    }
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${track.title}, ${item.label}, ${item.format.toUpperCase()}. Отправить`}
      onPress={share}
      style={({ pressed }) => [styles.exportRow, { opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={type.bodyStrong}>
          {track.title}
        </Text>
        <Text style={[type.mono, { fontSize: 11 }]}>
          {item.label} · {item.format.toUpperCase()} · {timeAgo(item.at)}
        </Text>
      </View>
      <Share2 size={18} color={studio.textPrimary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  exportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: studio.hairline,
  },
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
    gap: 4,
    paddingVertical: 12,
    borderBottomWidth: 2,
    marginBottom: -1,
  },
  empty: { alignItems: 'center', gap: spacing[3], paddingTop: spacing[12] },
});
