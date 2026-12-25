import { Heart, ListMusic, Play, Plus, Send, Share2 } from 'lucide-react-native';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedRef, useAnimatedScrollHandler, useDerivedValue, useSharedValue } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { AppHeader } from '@/components/AppHeader';
import { glass } from '@/components/Glass';
import { CollectionCard, EmptyState, UnderlineTabs } from '@/components/Scene';
import { BOTTOM_SPACE } from '@/components/TabBar';
import { TrackRow } from '@/components/TrackRow';
import { PillButton } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { fetchUserCollections, type Collection } from '@/lib/collections';
import { coverUri, exportUri, shareFile } from '@/lib/files';
import { timeAgo } from '@/lib/format';
import { useStore, type Track, type TrackExport } from '@/lib/store';
import { deleteTrack } from '@/lib/trash';
import { sceneAvailable } from '@/lib/scene';
import { pickAndImport } from '@/lib/upload';
import { GUTTER, spacing, studio, type } from '@/theme';
import { tr } from '@/lib/i18n';

type TabId = 'ready' | 'drafts' | 'sources' | 'lists' | 'liked';

const TABS: { id: TabId; label: string; note: string; filter: (t: Track) => boolean }[] = [
  {
    id: 'ready',
    get label() { return tr('Готовые'); },
    get note() { return tr('Сохранённые MP3 и WAV. Нажми на трек, чтобы послушать. Справа: выложить на Сцену и отправить файл.'); },
    filter: (t) => (t.exports?.length ?? 0) > 0,
  },
  {
    id: 'drafts',
    get label() { return tr('Черновики'); },
    get note() { return tr('Разделённые треки: миксы, которые ты настроил, но ещё не сохранил в файл.'); },
    filter: (t) => t.status === 'done' && !t.plain,
  },
  {
    id: 'sources',
    get label() { return tr('Исходники'); },
    get note() { return tr('Все твои треки и видео. Нажми, чтобы слушать; разделить на дорожки можно в плеере.'); },
    filter: () => true,
  },
  {
    id: 'lists',
    get label() { return tr('Плейлисты'); },
    get note() { return tr('Твои альбомы и плейлисты из треков Сцены. С замком видишь только ты.'); },
    filter: () => false,
  },
  {
    id: 'liked',
    get label() { return tr('Понравившиеся'); },
    get note() { return tr('Треки, которые тебе понравились. Сердечко на экране трека.'); },
    filter: (t) => !!t.liked,
  },
];

// Sections are pages of a horizontal pager: swipe left/right between them, and the line under the
// section names follows the finger (user asked, 2026-11-09).
export default function Library() {
  const tracks = useStore((s) => s.tracks);
  const { width: W } = useWindowDimensions();
  const START = 2; // «Исходники»: every track, the player's library (2026-12-25)
  const [tab, setTab] = useState<TabId>(TABS[START].id);
  const pager = useAnimatedRef<Animated.ScrollView>();
  const scrollX = useSharedValue(START * W);
  const lastIndex = useRef(START);
  const placed = useRef(false);

  const myId = useAuth((s) => (s.user && s.user.provider !== 'demo' ? s.user.id : null));
  const [cols, setCols] = useState<Collection[] | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!myId || !sceneAvailable()) return;
      fetchUserCollections(myId)
        .then(setCols)
        .catch(() => setCols((c) => c ?? []));
    }, [myId]),
  );

  const exportsList = tracks.flatMap((t) => (t.exports ?? []).map((e) => ({ t, e }))).sort((a, b) => b.e.at - a.e.at);
  const count = (x: (typeof TABS)[number]) =>
    x.id === 'ready' ? exportsList.length : x.id === 'lists' ? (cols?.length ?? 0) : tracks.filter(x.filter).length;

  const pick = (i: number) => {
    if (i !== lastIndex.current) {
      lastIndex.current = i;
      setTab(TABS[i].id);
    }
  };
  // The section name lights up as soon as the page is more than half way in.
  const shown = useSharedValue(START);
  const onScroll = useAnimatedScrollHandler((e) => {
    scrollX.value = e.contentOffset.x;
    const i = Math.max(0, Math.min(TABS.length - 1, Math.round(e.contentOffset.x / W)));
    if (i !== shown.value) {
      shown.value = i;
      scheduleOnRN(pick, i);
    }
  });
  const go = (i: number) => {
    lastIndex.current = i;
    setTab(TABS[i].id);
    pager.current?.scrollTo({ x: i * W, animated: true });
  };

  const page = useDerivedValue(() => (W > 0 ? scrollX.value / W : 0));

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: GUTTER, paddingTop: spacing[2] }}>
        <AppHeader title={tr('Медиатека')} />
        <View accessibilityRole="tablist" style={{ marginTop: spacing[3] }}>
          <UnderlineTabs
            options={TABS.map((x) => ({
              id: x.id,
              label: x.label,
              count: count(x),
              icon:
                x.id === 'lists'
                  ? (c: string) => <ListMusic size={19} color={c} />
                  : x.id === 'liked'
                    ? (c: string) => <Heart size={17} color={c} fill={x.id === tab ? c : 'transparent'} />
                    : undefined,
            }))}
            value={tab}
            onChange={(id) => go(TABS.findIndex((x) => x.id === id))}
            at={page}
            compact
          />
        </View>
      </View>

      <Animated.ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        contentOffset={{ x: START * W, y: 0 }}
        onScroll={onScroll}
        scrollEventThrottle={16}
        // contentOffset is iOS-only; jump to the start page everywhere once the pages are laid out.
        onContentSizeChange={() => {
          if (placed.current) return;
          placed.current = true;
          pager.current?.scrollTo({ x: lastIndex.current * W, animated: false });
        }}
        style={{ flex: 1 }}
      >
        {TABS.map((x) => {
          if (x.id === 'lists') {
            return (
              <ScrollView
                key={x.id}
                style={{ width: W }}
                contentContainerStyle={{ paddingHorizontal: GUTTER, paddingBottom: BOTTOM_SPACE }}
              >
                <Text style={[type.caption, { fontSize: 12, marginTop: 10 }]}>{x.note}</Text>
                <Playlists signedIn={!!myId} cols={cols} width={W} />
              </ScrollView>
            );
          }
          const items = tracks.filter(x.filter);
          const ready = x.id === 'ready';
          const empty = ready ? exportsList.length === 0 : items.length === 0;
          return (
            <ScrollView
              key={x.id}
              style={{ width: W }}
              contentContainerStyle={{ paddingHorizontal: GUTTER, paddingBottom: BOTTOM_SPACE }}
            >
              <Text style={[type.caption, { fontSize: 12, marginTop: 10 }]}>{x.note}</Text>
              {ready
                ? exportsList.map(({ t, e }) => <ExportRow key={e.file} track={t} item={e} />)
                : items.map((t) => <TrackRow key={t.id} track={t} onDelete={() => deleteTrack(t)} />)}
              {empty && (
                <EmptyState
                  title={ready ? tr('Пока нет сохранённых файлов') : tr('Здесь пусто')}
                  sub={
                    ready
                      ? tr('Открой трек и нажми «Сохранить», чтобы получить MP3 или WAV. Отсюда его можно выложить на Сцену.')
                      : tr('Загрузи трек, и он появится здесь.')
                  }
                  action={!ready ? <PillButton label={tr('Загрузить трек')} onPress={() => pickAndImport()} /> : undefined}
                />
              )}
            </ScrollView>
          );
        })}
      </Animated.ScrollView>
    </SafeAreaView>
  );
}

/** Медиатека → Плейлисты: a «Новый» tile, then my albums and playlists in two columns. */
function Playlists({ signedIn, cols, width }: { signedIn: boolean; cols: Collection[] | null; width: number }) {
  const tile = (width - GUTTER * 2 - 12) / 2;
  if (!sceneAvailable() || !signedIn) {
    return (
      <View style={styles.empty}>
        <Text style={[type.title, { fontSize: 22, textAlign: 'center' }]}>{tr('Собирай свои подборки')}</Text>
        <Text style={[type.caption, { textAlign: 'center' }]}>
          {sceneAvailable()
            ? tr('Войди в аккаунт, чтобы создавать альбомы и плейлисты.')
            : tr('Плейлисты работают, когда приложение подключено к серверу.')}
        </Text>
        {sceneAvailable() && <PillButton label={tr('Войти')} onPress={() => router.push('/profile')} />}
      </View>
    );
  }
  return (
    <View style={styles.grid}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tr('Новый плейлист или альбом')}
        onPress={() => router.push('/collection/edit')}
        style={({ pressed }) => [{ width: tile, gap: 6, transform: [{ scale: pressed ? 0.97 : 1 }] }]}
      >
        <View style={[styles.newTile, { width: tile, height: tile }]}>
          <View style={styles.newPlus}>
            <Plus size={26} color={studio.onPrimary} strokeWidth={2.5} />
          </View>
        </View>
        <Text style={[type.bodyStrong, { fontSize: 15 }]}>{tr('Создать')}</Text>
        <Text style={[type.caption, { fontSize: 12 }]}>{tr('Плейлист или альбом')}</Text>
      </Pressable>
      {(cols ?? []).map((c) => (
        <CollectionCard key={c.id} item={c} width={tile} />
      ))}
    </View>
  );
}

function ExportRow({ track, item }: { track: Track; item: TrackExport }) {
  const share = async () => {
    const uri = exportUri(item);
    if (!uri) return Alert.alert(tr('Файл не найден'), tr('Сохрани трек ещё раз.'));
    try {
      await shareFile(uri, item.format);
    } catch (e) {
      Alert.alert(tr('Не получилось'), (e as Error).message);
    }
  };
  const title = item.title ?? track.title;
  const cover = coverUri({ cover: item.cover }) ?? coverUri(track);
  return (
    <View style={styles.exportRow}>
      {/* The row opens the player; sending the file is its own button on the right. */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tr('{title}, {label}, {2}. Слушать', { title, label: item.label, 2: item.format.toUpperCase() })}
        onPress={() => router.push({ pathname: '/ready/[id]', params: { id: track.id, file: item.file } })}
        style={({ pressed }) => [styles.exportMain, { opacity: pressed ? 0.7 : 1 }]}
      >
        {cover ? (
          <Image source={{ uri: cover }} style={styles.exportCover} contentFit="cover" />
        ) : (
          <View style={[styles.exportCover, styles.exportCoverEmpty]}>
            <Play size={16} color={studio.textPrimary} fill={studio.textPrimary} />
          </View>
        )}
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={1} style={type.bodyStrong}>
            {title}
          </Text>
          <Text numberOfLines={1} style={[type.mono, { fontSize: 11 }]}>
            {item.postId ? <Text style={{ color: ON_SCENE }}>{tr('На Сцене ·')}{' '}</Text> : null}
            {item.label} · {item.format.toUpperCase()} · {timeAgo(item.at)}
          </Text>
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={item.postId ? tr('Открыть на Сцене: {title}', { title }) : tr('Выложить на Сцену: {title}', { title })}
        onPress={() =>
          item.postId
            ? router.push({ pathname: '/post/[id]', params: { id: item.postId } })
            : router.push({ pathname: '/publish/[id]', params: { id: track.id, file: item.file } })
        }
        hitSlop={8}
        style={[styles.exportShare, item.postId && styles.onScene]}
      >
        <Send size={17} color={item.postId ? ON_SCENE : studio.textPrimary} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={tr('Отправить файл: {title}', { title })} onPress={share} hitSlop={12} style={styles.exportShare}>
        <Share2 size={18} color={studio.textPrimary} />
      </Pressable>
    </View>
  );
}

const ON_SCENE = studio.textStrong;

const styles = StyleSheet.create({
  onScene: { borderRadius: 22, backgroundColor: studio.panelRaised },
  exportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: studio.hairline,
  },
  exportMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingVertical: 10 },
  exportCover: { width: 54, height: 54, borderRadius: 14 },
  exportCoverEmpty: { backgroundColor: studio.panelRaised, alignItems: 'center', justifyContent: 'center' },
  exportShare: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, rowGap: 18, marginTop: spacing[4] },
  newTile: {
    borderRadius: 18,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: glass.borderStrong,
    backgroundColor: glass.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newPlus: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: studio.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: { alignItems: 'center', gap: spacing[3], paddingTop: spacing[12] },
});
