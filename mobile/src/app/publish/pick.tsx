// «Что выложить?»: opens from «Выложить трек» on Главная (Сцена). Saved files from Медиатека → Готовые
// come first (they go up as they are), then split tracks whose current mix gets rendered to MP3.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { ChevronRight, X } from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { glass } from '@/components/Glass';
import { useTopInset } from '@/components/useTopInset';
import { IconButton, PillButton } from '@/components/ui';
import { coverUri } from '@/lib/files';
import { timeAgo } from '@/lib/format';
import { useStore, type Track, type TrackExport, isSplit } from '@/lib/store';
import { pickAndProcess } from '@/lib/upload';
import { GUTTER, spacing, studio, type, themed } from '@/theme';
import { CoverDisc } from '@/components/CoverDisc';
import { tr } from '@/lib/i18n';

export default function PickToPublish() {
  const top = useTopInset();
  const { bottom } = useSafeAreaInsets();
  const tracks = useStore((s) => s.tracks);
  const files = tracks
    .flatMap((t) => (t.exports ?? []).filter((e) => !e.postId).map((e) => ({ t, e })))
    .sort((a, b) => b.e.at - a.e.at);
  // Only split tracks: a song added just to listen to is not the user's own work (Сцена rules).
  const mixes = tracks.filter(isSplit);

  const open = (t: Track, e?: TrackExport) =>
    router.replace({ pathname: '/publish/[id]', params: e ? { id: t.id, file: e.file } : { id: t.id } });

  return (
    <View style={{ flex: 1, backgroundColor: studio.backgroundSheet, paddingTop: top + spacing[2] }}>
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <Text style={[type.title, { fontSize: 26, lineHeight: 30 }]}>{tr('Что выложить?')}</Text>
          <Text style={[type.caption, { fontSize: 12 }]}>{tr('На Сцену идёт только своя музыка')}</Text>
        </View>
        <IconButton label={tr('Закрыть')} onPress={() => router.back()}>
          <X size={18} color={studio.textPrimary} />
        </IconButton>
      </View>

      {files.length === 0 && mixes.length === 0 ? (
        <View style={styles.empty}>
          <Text style={[type.title, { fontSize: 22, textAlign: 'center' }]}>{tr('Пока нечего выложить')}</Text>
          <Text style={[type.caption, { textAlign: 'center' }]}>
            {tr('Загрузи свой бит или трек: он разделится на дорожки, и его можно будет выложить.')}
          </Text>
          <PillButton
            label={tr('Загрузить трек')}
            variant="solid"
            onPress={() => {
              router.back();
              void pickAndProcess();
            }}
          />
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: GUTTER, paddingBottom: bottom + 24, gap: 6 }}>
          {files.length > 0 && <Text style={[type.label, styles.section]}>{tr('Готовые файлы')}</Text>}
          {files.map(({ t, e }) => (
            <Row
              key={e.file}
              title={e.title ?? t.title}
              sub={`${e.label} · ${e.format.toUpperCase()} · ${timeAgo(e.at)}`}
              cover={coverUri({ cover: e.cover }) ?? coverUri(t)}
              track={t}
              onPress={() => open(t, e)}
            />
          ))}
          {mixes.length > 0 && <Text style={[type.label, styles.section]}>{tr('Треки из Студии')}</Text>}
          {mixes.map((t) => (
            <Row
              key={t.id}
              title={t.title}
              sub={tr('Текущий микс, соберётся в MP3')}
              cover={coverUri(t)}
              track={t}
              onPress={() => open(t)}
            />
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function Row({
  title,
  sub,
  cover,
  track,
  onPress,
}: {
  title: string;
  sub: string;
  cover: string | null;
  track: Track;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tr('Выложить: {title}', { title })}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
    >
      {cover ? (
        <Image source={{ uri: cover }} style={styles.cover} contentFit="cover" />
      ) : (
        <View style={[styles.cover, styles.coverEmpty]}>
          <CoverDisc size={48} />
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={1} style={type.bodyStrong}>
          {title}
        </Text>
        <Text numberOfLines={1} style={[type.caption, { fontSize: 12 }]}>
          {sub}
        </Text>
      </View>
      <ChevronRight size={18} color={studio.textSecondary} />
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: GUTTER, paddingBottom: spacing[3] },
  section: { marginTop: spacing[3], marginBottom: 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: glass.border,
    backgroundColor: glass.fill,
  },
  cover: { width: 48, height: 48, borderRadius: 12 },
  coverEmpty: { backgroundColor: studio.panel, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing[3], paddingHorizontal: GUTTER * 2 },
}));
