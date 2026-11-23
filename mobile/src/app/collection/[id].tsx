// An album or playlist on Сцена: cover with a blurred halo, a glass panel with the title and «Играть
// всё», then the tracks. The owner adds tracks, edits name/cover/privacy, sets the order with arrows,
// removes a track with a long press and deletes the whole thing.
import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ArrowDown, ArrowUp, ChevronLeft, Lock, Pencil, Play, Shuffle, Trash2 } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { Glass, glass } from '@/components/Glass';
import { AuthorRow, EmptyState, PostCard, PostCover, Tag } from '@/components/Scene';
import { useTopInset } from '@/components/useTopInset';
import { IconButton, PillButton } from '@/components/ui';
import { Vinyl } from '@/components/Vinyl';
import {
  deleteCollection,
  fetchCollection,
  kindLabel,
  reorderCollection,
  setInCollection,
  type Collection,
} from '@/lib/collections';
import { plural } from '@/lib/format';
import { clock, type Post } from '@/lib/scene';
import { playPost } from '@/lib/scenePlayer';
import { GUTTER, spacing, stem, studio, type } from '@/theme';

const FULL = { vocals: 1, drums: 1, bass: 1, other: 1 };

export default function CollectionScreen() {
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const top = useTopInset();
  const [data, setData] = useState<{ collection: Collection; posts: Post[]; isMine: boolean } | null>(null);
  const [missing, setMissing] = useState(false);
  /** Track order being edited (post ids), or null when not reordering. */
  const [order, setOrder] = useState<Post[] | null>(null);
  const [saving, setSaving] = useState(false);
  const opened = useRef(false);

  // Reload on every visit: tracks may have been added or the name changed in a modal.
  useFocusEffect(
    useCallback(() => {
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
    }, [id]),
  );

  // A just created album or playlist goes straight to picking tracks.
  useEffect(() => {
    if (fresh && data?.isMine && !opened.current) {
      opened.current = true;
      router.push({ pathname: '/collection/add', params: { id } });
    }
  }, [fresh, data?.isMine, id]);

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

  const move = (i: number, d: -1 | 1) =>
    setOrder((o) => {
      if (!o || i + d < 0 || i + d >= o.length) return o;
      const n = [...o];
      [n[i], n[i + d]] = [n[i + d], n[i]];
      return n;
    });

  const saveOrder = async () => {
    if (!order) return;
    setSaving(true);
    try {
      await reorderCollection(c.id, order.map((p) => p.id));
      setData((d) => (d ? { ...d, posts: order } : d));
      setOrder(null);
    } catch (e) {
      Alert.alert('Не получилось', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const list = order ?? posts;

  const shuffle = () => {
    const q = [...posts].sort(() => Math.random() - 0.5);
    if (q[0]) playPost(q[0], q);
  };

  return (
    <View style={{ flex: 1, backgroundColor: studio.backgroundBody }}>
      <FlatList
        data={list}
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
                {!c.isPublic ? (
                  <View style={styles.private}>
                    <Lock size={11} color={studio.textSecondary} />
                    <Text style={[type.caption, { fontSize: 11 }]}>только ты</Text>
                  </View>
                ) : null}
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
                  <View style={{ marginLeft: 'auto', flexDirection: 'row', gap: 8 }}>
                    <IconButton
                      label="Изменить"
                      onPress={() => router.push({ pathname: '/collection/edit', params: { id: c.id } })}
                    >
                      <Pencil size={17} color={studio.textPrimary} />
                    </IconButton>
                    <IconButton label="Удалить" onPress={removeAll}>
                      <Trash2 size={17} color={studio.textPrimary} />
                    </IconButton>
                  </View>
                ) : null}
              </View>
            </Glass>
            {isMine ? (
              <View style={styles.ownerRow}>
                {order ? (
                  <>
                    <PillButton small variant="outline" label="Отмена" onPress={() => setOrder(null)} style={{ flex: 1 }} />
                    <PillButton
                      small
                      variant="solid"
                      label={saving ? 'Сохраняю…' : 'Готово'}
                      disabled={saving}
                      onPress={saveOrder}
                      style={{ flex: 1 }}
                    />
                  </>
                ) : (
                  <>
                    <PillButton
                      small
                      label="+ Добавить"
                      accessibilityLabel="Добавить треки"
                      onPress={() => router.push({ pathname: '/collection/add', params: { id: c.id } })}
                      style={{ flex: 1 }}
                    />
                    {posts.length > 1 ? (
                      <PillButton small variant="outline" label="Порядок" onPress={() => setOrder(posts)} style={{ flex: 1 }} />
                    ) : null}
                  </>
                )}
              </View>
            ) : null}
            <View style={{ paddingHorizontal: GUTTER }}>
              <AuthorRow author={c.author} />
              {isMine && posts.length > 0 && !order ? (
                <Text style={[type.caption, { fontSize: 12 }]}>Удержи трек, чтобы убрать его отсюда.</Text>
              ) : null}
            </View>
          </View>
        }
        ListEmptyComponent={
          <EmptyState
            title="Пока пусто"
            sub={isMine ? 'Нажми «Добавить треки» выше или «В плейлист» на любом треке Сцены.' : 'Автор ещё ничего сюда не добавил.'}
          />
        }
        renderItem={({ item, index }) =>
          order ? (
            <View style={[styles.orderRow, { marginHorizontal: GUTTER }]}>
              <Text style={[type.num, { width: 22, color: studio.textSecondary }]}>{index + 1}</Text>
              <PostCover post={item} size={44} radius={8} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={[type.bodyStrong, { fontSize: 15 }]}>
                  {item.title}
                </Text>
                <Text numberOfLines={1} style={[type.caption, { fontSize: 12 }]}>
                  {item.author.username}
                </Text>
              </View>
              <IconButton label="Выше" onPress={() => move(index, -1)}>
                <ArrowUp size={17} color={index === 0 ? studio.textMuted : studio.textPrimary} />
              </IconButton>
              <IconButton label="Ниже" onPress={() => move(index, 1)}>
                <ArrowDown size={17} color={index === list.length - 1 ? studio.textMuted : studio.textPrimary} />
              </IconButton>
            </View>
          ) : (
            <View style={{ paddingHorizontal: GUTTER }}>
              <PostCard post={item} queue={posts} onChange={replace} onLongPress={isMine ? () => removeItem(item) : undefined} />
            </View>
          )
        }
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
  private: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: glass.border,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  ownerRow: { flexDirection: 'row', gap: 10, paddingHorizontal: GUTTER },
  orderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: glass.border,
    backgroundColor: glass.fill,
  },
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
