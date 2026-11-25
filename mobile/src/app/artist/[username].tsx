// An author's public page on Сцена: nickname as the signature, followers, follow button, releases.
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronLeft, MoreHorizontal } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, FlatList, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Glass } from '@/components/Glass';
import { Chips, CollectionCard, EmptyState, PostCard } from '@/components/Scene';
import { useTopInset } from '@/components/useTopInset';
import { Avatar, IconButton, PillButton } from '@/components/ui';
import { fetchUserCollections, type Collection } from '@/lib/collections';
import { plural } from '@/lib/format';
import { setBlocked } from '@/lib/moderation';
import { fetchArtist, setFollowing, type ArtistPage, type Post } from '@/lib/scene';
import { GUTTER, spacing, studio, type } from '@/theme';

type Tab = 'all' | 'track' | 'set' | 'album' | 'playlist';

export default function Artist() {
  const { username } = useLocalSearchParams<{ username: string }>();
  const top = useTopInset();
  const [page, setPage] = useState<ArtistPage | null>(null);
  const [missing, setMissing] = useState(false);
  const [tab, setTab] = useState<Tab>('all');
  const [cols, setCols] = useState<Collection[]>([]);
  const { width } = useWindowDimensions();
  const tile = (width - GUTTER * 2 - 12) / 2;

  useEffect(() => {
    let live = true;
    fetchArtist(username)
      .then((p) => {
        if (!live) return;
        if (p) {
          setPage(p);
          fetchUserCollections(p.author.id)
            .then((c) => live && setCols(c))
            .catch(() => {});
        } else setMissing(true);
      })
      .catch(() => live && setMissing(true));
    return () => {
      live = false;
    };
  }, [username]);

  const follow = async () => {
    if (!page) return;
    const next = !page.following;
    setPage({ ...page, following: next, followers: page.followers + (next ? 1 : -1) });
    try {
      await setFollowing(page.author.id, next);
    } catch (e) {
      setPage(page);
      Alert.alert('Не получилось', (e as Error).message);
    }
  };

  const unblock = async () => {
    if (!page) return;
    try {
      await setBlocked(page.author.id, false);
      const fresh = await fetchArtist(username);
      if (fresh) setPage(fresh);
    } catch (e) {
      Alert.alert('Не получилось', (e as Error).message);
    }
  };

  const replace = (p: Post) => setPage((pg) => (pg ? { ...pg, posts: pg.posts.map((x) => (x.id === p.id ? p : x)) } : pg));
  const colTab = tab === 'album' || tab === 'playlist';
  const posts = page && !colTab ? page.posts.filter((p) => tab === 'all' || p.kind === tab) : [];
  const shownCols = cols.filter((c) => c.kind === tab);
  const albums = cols.some((c) => c.kind === 'album');
  const playlists = cols.some((c) => c.kind === 'playlist');
  const likes = page ? page.posts.reduce((n, p) => n + p.likeCount, 0) : 0;

  return (
    <View style={{ flex: 1, backgroundColor: studio.backgroundBody }}>
      <FlatList
        data={posts}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ paddingTop: top + 60, paddingHorizontal: GUTTER, paddingBottom: 48, gap: 12 }}
        ListHeaderComponent={
          page ? (
            <View style={{ alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <Avatar uri={page.author.avatarUrl} name={page.author.firstName} diameter={96} />
              <Text style={[type.display, { fontSize: 32, lineHeight: 36, textAlign: 'center' }]}>{page.author.username}</Text>
              <Text style={type.caption}>{page.author.firstName}</Text>
              {page.author.bio ? (
                <Text style={[type.body, { textAlign: 'center', color: studio.textSecondary }]}>{page.author.bio}</Text>
              ) : null}
              <View style={styles.stats}>
                <Stat n={page.posts.length} label={plural(page.posts.length, 'релиз', 'релиза', 'релизов')} />
                <Stat n={page.followers} label={plural(page.followers, 'подписчик', 'подписчика', 'подписчиков')} />
                <Stat n={likes} label={plural(likes, 'лайк', 'лайка', 'лайков')} />
              </View>
              {page.isMe ? (
                <PillButton label="Редактировать профиль" variant="outline" onPress={() => router.push('/profile')} />
              ) : page.blocked ? (
                <PillButton label="Разблокировать" variant="outline" onPress={unblock} style={{ alignSelf: 'stretch' }} />
              ) : (
                <PillButton
                  label={page.following ? 'Ты подписан' : 'Подписаться'}
                  variant={page.following ? 'outline' : 'solid'}
                  onPress={follow}
                  style={{ alignSelf: 'stretch' }}
                />
              )}
              <View style={{ alignSelf: 'stretch', marginTop: spacing[3] }}>
                <Chips
                  options={[
                    { id: 'all', label: 'Всё' },
                    { id: 'track', label: 'Треки' },
                    { id: 'set', label: 'Сеты' },
                    ...(albums ? [{ id: 'album' as const, label: 'Альбомы' }] : []),
                    ...(playlists ? [{ id: 'playlist' as const, label: 'Плейлисты' }] : []),
                  ]}
                  value={tab}
                  onChange={setTab}
                />
              </View>
            </View>
          ) : (
            <Text style={[type.caption, { textAlign: 'center', marginTop: 40 }]}>
              {missing ? 'Такого автора нет.' : 'Загружаю…'}
            </Text>
          )
        }
        ListEmptyComponent={
          !page ? undefined : colTab ? (
            <View style={styles.grid}>
              {shownCols.map((c) => (
                <CollectionCard key={c.id} item={c} width={tile} />
              ))}
            </View>
          ) : (
            <EmptyState title="Пока без релизов" sub="Когда автор что-то выложит, оно будет здесь." />
          )
        }
        renderItem={({ item }) => <PostCard post={item} queue={posts} onChange={replace} />}
      />
      <View style={[styles.top, { top: top + spacing[2] }]} pointerEvents="box-none">
        <IconButton label="Назад" onPress={() => router.back()}>
          <ChevronLeft size={20} color={studio.textPrimary} />
        </IconButton>
        <View style={{ flex: 1 }} />
        {page && !page.isMe ? (
          <IconButton
            label="Пожаловаться или заблокировать"
            onPress={() =>
              router.push({ pathname: '/report', params: { profileId: page.author.id, username: page.author.username } })
            }
          >
            <MoreHorizontal size={18} color={studio.textPrimary} />
          </IconButton>
        ) : null}
      </View>
    </View>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <Glass style={styles.stat}>
      <Text style={[type.num, { fontSize: 18 }]}>{n >= 1000 ? `${(n / 1000).toFixed(1).replace('.', ',')}K` : n}</Text>
      <Text style={[type.caption, { fontSize: 11 }]}>{label}</Text>
    </Glass>
  );
}

const styles = StyleSheet.create({
  top: { position: 'absolute', left: GUTTER, right: GUTTER, flexDirection: 'row' },
  stats: { flexDirection: 'row', gap: 8, alignSelf: 'stretch', marginVertical: spacing[2] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, rowGap: 18 },
  stat: { flex: 1, borderRadius: 16, paddingVertical: 10, alignItems: 'center', gap: 2 },
});
