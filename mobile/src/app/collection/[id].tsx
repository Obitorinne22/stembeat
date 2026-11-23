// An album or playlist on Сцена: cover with a blurred halo, a glass panel with the title and «Играть
// всё», then the tracks. The owner removes a track with a long press and deletes the whole thing.
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronLeft, Play, Shuffle, Trash2 } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { Glass } from '@/components/Glass';
import { AuthorRow, EmptyState, PostCard, Tag } from '@/components/Scene';
import { useTopInset } from '@/components/useTopInset';
import { IconButton } from '@/components/ui';
import { Vinyl } from '@/components/Vinyl';
import { deleteCollection, fetchCollection, kindLabel, setInCollection, type Collection } from '@/lib/collections';
import { plural } from '@/lib/format';
import { clock, type Post } from '@/lib/scene';
import { playPost } from '@/lib/scenePlayer';
import { GUTTER, spacing, stem, studio, type } from '@/theme';

const FULL = { vocals: 1, drums: 1, bass: 1, other: 1 };

export default function CollectionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const top = useTopInset();
  const [data, setData] = useState<{ collection: Collection; posts: Post[]; isMine: boolean } | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let live = true;
    fetchCollection(id)
      .then((d) => {
        if (!live) return;
        if (d) setData(d);
        else setMissing(true);
      })
      .catch(() => live && setMissing(true));
    return () => {
      live = false;
    };
  }, [id]);

  const back = (
    <View style={[styles.top, { top: top + spacing[2] }]} pointerEvents="box-none">
      <IconButton label="Назад" onPress={() => router.back()}>
        <ChevronLeft size={20} color={studio.textPrimary} />
      </IconButton>
    </View>
  );

  if (!data) {
    return (
      <View style={[styles.center, { paddingTop: top }]}>
        <Text style={type.caption}>{missing ? 'Альбом или плейлист удалён.' : 'Загружаю…'}</Text>
        {back}
      </View>
    );
  }

  const { collection: c, posts, isMine } = data;
  const total = posts.reduce((s, p) => s + (p.duration ?? 0), 0);
  const replace = (p: Post) => setData((d) => (d ? { ...d, posts: d.posts.map((x) => (x.id === p.id ? p : x)) } : d));

  const removeItem = (p: Post) =>
    Alert.alert(`Убрать из «${c.title}»?`, `«${p.title}» останется на Сцене.`, [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Убрать',
        style: 'destructive',
        onPress: async () => {
          try {
            await setInCollection(c.id, p.id, false);
            setData((d) =>
              d
                ? {
                    ...d,
                    posts: d.posts.filter((x) => x.id !== p.id),
                    collection: { ...d.collection, itemCount: Math.max(0, d.collection.itemCount - 1) },
                  }
                : d,
            );
          } catch (e) {
            Alert.alert('Не получилось', (e as Error).message);
          }
        },
      },
    ]);

  const removeAll = () =>
    Alert.alert(`Удалить ${c.kind === 'album' ? 'альбом' : 'плейлист'}?`, 'Сами треки останутся на Сцене.', [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Удалить',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteCollection(c.id);
            router.back();
          } catch (e) {
            Alert.alert('Не удалось удалить', (e as Error).message);
          }
        },
      },
    ]);

  const shuffle = () => {
    const q = [...posts].sort(() => Math.random() - 0.5);
    if (q[0]) playPost(q[0], q);
  };

  return (
    <View style={{ flex: 1, backgroundColor: studio.backgroundBody }}>
      <FlatList
        data={posts}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ paddingTop: top + 64, paddingBottom: 48, gap: 12 }}
        ListHeaderComponent={
          <View style={{ gap: spacing[3], marginBottom: 4 }}>
            <View style={styles.art}>
              {c.coverUrl ? (
                <>
                  <Image source={{ uri: c.coverUrl }} style={styles.halo} contentFit="cover" transition={200} blurRadius={60} />
                  <Image source={{ uri: c.coverUrl }} style={styles.cover} contentFit="cover" transition={200} />
                </>
              ) : (
                <Vinyl size={220} mix={FULL} />
              )}
            </View>
            <Glass strong glow intensity={60} style={styles.panel}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Tag label={kindLabel(c.kind).toLowerCase()} color={c.kind === 'album' ? stem.other : stem.bass} />
              </View>
              <Text style={[type.title, { fontSize: 26, lineHeight: 30 }]}>{c.title}</Text>
              {c.description ? <Text style={[type.body, { color: studio.textSecondary }]}>{c.description}</Text> : null}
              <Text style={type.mono}>
                {posts.length} {plural(posts.length, 'трек', 'трека', 'треков')}
                {total ? ` · ${clock(total)}` : ''}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Играть всё"
                  disabled={!posts.length}
                  onPress={() => posts[0] && playPost(posts[0], posts)}
                  style={[styles.playAll, !posts.length && { opacity: 0.4 }]}
                >
                  <Play size={18} color={studio.onPrimary} fill={studio.onPrimary} />
                  <Text style={[type.tab, { color: studio.onPrimary, fontSize: 14, letterSpacing: 1.2 }]}>ИГРАТЬ</Text>
                </Pressable>
                <IconButton label="Вперемешку" onPress={shuffle}>
                  <Shuffle size={18} color={studio.textPrimary} />
                </IconButton>
                {isMine ? (
                  <Pressable accessibilityRole="button" accessibilityLabel="Удалить" onPress={removeAll} hitSlop={8} style={{ marginLeft: 'auto' }}>
                    <Trash2 size={20} color={studio.textSecondary} />
                  </Pressable>
                ) : null}
              </View>
            </Glass>
            <View style={{ paddingHorizontal: GUTTER }}>
              <AuthorRow author={c.author} />
              {isMine && posts.length > 0 ? (
                <Text style={[type.caption, { fontSize: 12 }]}>Удержи трек, чтобы убрать его отсюда.</Text>
              ) : null}
            </View>
          </View>
        }
        ListEmptyComponent={
          <EmptyState
            title="Пока пусто"
            sub={isMine ? 'Открой трек на Сцене и нажми «В плейлист», чтобы добавить его сюда.' : 'Автор ещё ничего сюда не добавил.'}
          />
        }
        renderItem={({ item }) => (
          <View style={{ paddingHorizontal: GUTTER }}>
            <PostCard post={item} queue={posts} onChange={replace} onLongPress={isMine ? () => removeItem(item) : undefined} />
          </View>
        )}
      />
      {back}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: studio.backgroundBody },
  top: { position: 'absolute', left: GUTTER, right: GUTTER, flexDirection: 'row' },
  art: { alignItems: 'center', justifyContent: 'center', height: 260 },
  halo: { position: 'absolute', width: 320, height: 320, borderRadius: 160, opacity: 0.55 },
  cover: { width: 240, height: 240, borderRadius: 20 },
  panel: { marginHorizontal: GUTTER, marginTop: -56, borderRadius: 26, padding: 18, gap: 10 },
  playAll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 48,
    paddingHorizontal: 22,
    borderRadius: 24,
    backgroundColor: studio.primary,
  },
});
