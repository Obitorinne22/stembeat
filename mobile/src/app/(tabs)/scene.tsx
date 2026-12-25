// Главная = «Сцена», laid out like Spotify's Home (user asked, 2026-11-23): profile avatar and filter
// chips on top, a 2-column grid of quick tiles, then horizontal shelves (new releases, following,
// authors, DJ sets, open stems). Picking a chip other than «Всё» shows that feed as a list of cards.
// What to do with your own track lives in the next tab, «Студия».
import { router, useFocusEffect } from 'expo-router';
import { AudioLines, ChevronRight, Send } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ProfileButton } from '@/components/AppHeader';
import { ArtistName, Chips, EmptyState, PostCard, PostCover } from '@/components/Scene';
import { BOTTOM_SPACE } from '@/components/TabBar';
import { Avatar, Tape } from '@/components/ui';
import { Wordmark } from '@/components/Wordmark';
import { useAuth } from '@/lib/auth';
import { DJ_ENABLED, shownPost } from '@/lib/features';
import { fetchFeed, sceneAvailable, type Author, type FeedTab, type Post } from '@/lib/scene';
import { useScenePlayer } from '@/lib/scenePlayer';
import { GUTTER, spacing, studio, type, themed } from '@/theme';
import { tr } from '@/lib/i18n';

type Filter = 'all' | 'tracks' | FeedTab;

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', get label() { return tr('Всё'); } },
  { id: 'tracks', get label() { return tr('Треки'); } },
  { id: 'sets', get label() { return tr(DJ_ENABLED ? 'Сеты' : 'Сеты · скоро'); } },
  { id: 'stems', get label() { return tr('Открытые стемы'); } },
  { id: 'following', get label() { return tr('Подписки'); } },
];

type Feeds = { new: Post[]; following: Post[]; sets: Post[]; stems: Post[] };
const NONE: Feeds = { new: [], following: [], sets: [], stems: [] };

const TILE = 148;

export default function Home() {
  const [filter, setFilter] = useState<Filter>('all');
  const [feeds, setFeeds] = useState<Feeds | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const signedIn = useAuth((s) => !!s.user && s.user.provider !== 'demo');

  const load = useCallback(async () => {
    if (!sceneAvailable()) {
      setFeeds(NONE);
      setError(tr('Сцена работает, когда приложение подключено к серверу.'));
      return;
    }
    // DJ sets are hidden for the beta (lib/features.ts): no sets feed, and set posts are left out of the rest.
    const tabs: FeedTab[] = DJ_ENABLED ? ['new', 'following', 'sets', 'stems'] : ['new', 'following', 'stems'];
    const got = await Promise.allSettled(tabs.map((t) => fetchFeed(t)));
    const next = { ...NONE };
    got.forEach((r, i) => {
      if (r.status === 'fulfilled') next[tabs[i] as keyof Feeds] = r.value.filter(shownPost);
    });
    const failed = got[0]?.status === 'rejected' ? (got[0].reason as Error).message : null;
    setError(failed);
    setFeeds(next);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // Likes change a post in every shelf it appears in.
  const replace = (p: Post) =>
    setFeeds((f) =>
      f
        ? {
            new: f.new.map((x) => (x.id === p.id ? p : x)),
            following: f.following.map((x) => (x.id === p.id ? p : x)),
            sets: f.sets.map((x) => (x.id === p.id ? p : x)),
            stems: f.stems.map((x) => (x.id === p.id ? p : x)),
          }
        : f,
    );

  const f = feeds ?? NONE;
  const list =
    filter === 'all' ? [] : filter === 'tracks' ? f.new.filter((p) => p.kind === 'track') : f[filter];

  const empty =
    filter === 'sets' && !DJ_ENABLED ? (
      <EmptyState
        title={tr('DJ-сеты скоро')}
        sub={tr('Скоро здесь появятся сеты: две деки, стемы, запись микса с треклистом и публикация на Сцену.')}
      />
    ) : error != null ? (
      <EmptyState title={tr('Не загрузилось')} sub={error} />
    ) : feeds == null ? (
      <Text style={[type.caption, { textAlign: 'center', paddingVertical: 40 }]}>{tr('Загружаю…')}</Text>
    ) : filter === 'following' && !signedIn ? (
      <EmptyState title={tr('Войди в аккаунт')} sub={tr('Подписывайся на авторов, и их новинки появятся здесь.')} />
    ) : filter === 'following' ? (
      <EmptyState title={tr('Пока пусто')} sub={tr('Подпишись на авторов на главной или через поиск.')} />
    ) : (
      <EmptyState
        title={tr('Здесь будут новинки')}
        sub={tr('Стань первым: выложи свой бит или трек. Публикуется только своя музыка.')}
      />
    );

  const refresh = (
    <RefreshControl
      tintColor={studio.textSecondary}
      refreshing={refreshing}
      onRefresh={async () => {
        setRefreshing(true);
        await load();
        setRefreshing(false);
      }}
    />
  );

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1 }}>
      {/* Concept top bar: the wordmark and the avatar, the filter chips under them. */}
      <View style={styles.top}>
        <Wordmark size={22} />
        <ProfileButton />
      </View>
      <View style={styles.chips}>
        <Chips options={FILTERS} value={filter} onChange={setFilter} />
      </View>
      {filter !== 'all' ? (
        // A feed can be 40 cards with blurred covers: a virtualized list keeps scrolling smooth.
        <FlatList
          data={list}
          keyExtractor={(p) => p.id}
          contentContainerStyle={[styles.content, { gap: 12 }]}
          renderItem={({ item }) => <PostCard post={item} queue={list} onChange={replace} />}
          ListEmptyComponent={empty}
          initialNumToRender={6}
          windowSize={7}
          removeClippedSubviews
          refreshControl={refresh}
        />
      ) : (
        <ScrollView contentContainerStyle={styles.content} refreshControl={refresh}>
          {f.new.length === 0 ? (
            <>
              {empty}
              <PublishBanner />
              <StudioBanner />
            </>
          ) : (
            <View style={{ gap: 28 }}>
              <QuickGrid posts={f.new.slice(0, 6)} />
              <PublishBanner />
              <Shelf title={tr('Новые релизы')} posts={f.new.filter((p) => p.kind === 'track').slice(0, 12)} />
              {f.following.length > 0 && <Shelf title={tr('Из подписок')} posts={f.following.slice(0, 12)} />}
              <Authors posts={f.new} />
              {f.sets.length > 0 && <Shelf title={tr('DJ-сеты')} posts={f.sets.slice(0, 12)} />}
              {f.stems.length > 0 && (
                <Shelf title={tr('Открытые стемы')} sub={tr('Авторы разрешили брать дорожки')} posts={f.stems.slice(0, 12)} />
              )}
              <StudioBanner />
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const openPost = (p: Post) => router.push({ pathname: '/post/[id]', params: { id: p.id } });

/** Spotify's top block: compact tiles in two columns, cover on the left and the title next to it. */
function QuickGrid({ posts }: { posts: Post[] }) {
  const current = useScenePlayer((s) => s.post?.id);
  const { width } = useWindowDimensions();
  const w = (width - GUTTER * 2 - 8) / 2;
  return (
    <View style={styles.quick}>
      {posts.map((p) => (
        <Pressable
          key={p.id}
          accessibilityRole="button"
          accessibilityLabel={`${p.title}, ${p.author.username}`}
          onPress={() => openPost(p)}
          style={({ pressed }) => [styles.quickTile, { width: w, transform: [{ scale: pressed ? 0.97 : 1 }] }]}
        >
          <PostCover post={p} size={44} radius={10} />
          <Text numberOfLines={2} style={[type.bodyStrong, { flex: 1, fontSize: 13, lineHeight: 17 }]}>
            {p.title}
          </Text>
          {current === p.id && <View style={styles.dot} />}
        </Pressable>
      ))}
    </View>
  );
}

function ShelfTitle({ title, sub, onMore }: { title: string; sub?: string; onMore?: () => void }) {
  return (
    <View style={styles.shelfHead}>
      <View style={{ flex: 1 }}>
        <Text style={[type.title, { fontSize: 22, lineHeight: 26 }]}>{title}</Text>
        {sub ? <Text style={[type.caption, { fontSize: 12 }]}>{sub}</Text> : null}
      </View>
      {onMore ? (
        <Pressable accessibilityRole="link" hitSlop={8} onPress={onMore}>
          <Text style={[type.caption, { fontSize: 13, color: studio.textSecondary }]}>{tr('Все')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Horizontal row of square covers with title and author under each, like Spotify's shelves. */
function Shelf({ title, sub, posts }: { title: string; sub?: string; posts: Post[] }) {
  if (!posts.length) return null;
  return (
    <View style={{ gap: 12 }}>
      <ShelfTitle title={title} sub={sub} />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -GUTTER }}
        contentContainerStyle={{ gap: 14, paddingHorizontal: GUTTER }}
      >
        {posts.map((p) => (
          <Pressable
            key={p.id}
            accessibilityRole="button"
            accessibilityLabel={`${p.title}, ${p.author.username}`}
            onPress={() => openPost(p)}
            style={({ pressed }) => [{ width: TILE, gap: 6, transform: [{ scale: pressed ? 0.97 : 1 }] }]}
          >
            <View style={styles.cover}>
              <PostCover post={p} size={TILE} radius={0} />
              {/* Tape stickers like the concept: BPM on paper, set / open stems on red. */}
              <View style={styles.tapes}>
                {p.kind === 'set' ? <Tape label={tr('Сет')} dark size={10} /> : p.openStems ? <Tape label={tr('Стемы')} dark size={10} /> : null}
                {p.bpm ? <Tape label={`${Math.round(p.bpm)} BPM`} size={10} /> : null}
              </View>
            </View>
            <Text numberOfLines={1} style={[type.bodyStrong, { fontSize: 14 }]}>
              {p.title}
            </Text>
            <Text numberOfLines={1} style={[type.caption, { fontSize: 12 }]}>
              <ArtistName username={p.author.username} />
              {p.genre ? ` · ${p.genre}` : ''}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

/** Round avatars of the people behind the latest releases (Spotify's «Popular artists»). */
function Authors({ posts }: { posts: Post[] }) {
  const seen = new Map<string, Author>();
  for (const p of posts) if (!seen.has(p.author.id)) seen.set(p.author.id, p.author);
  const people = [...seen.values()].slice(0, 12);
  if (people.length < 2) return null;
  return (
    <View style={{ gap: 12 }}>
      <ShelfTitle title={tr('Авторы')} />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -GUTTER }}
        contentContainerStyle={{ gap: 16, paddingHorizontal: GUTTER }}
      >
        {people.map((a) => (
          <Pressable
            key={a.id}
            accessibilityRole="button"
            accessibilityLabel={tr('Профиль {username}', { username: a.username })}
            onPress={() => router.push({ pathname: '/artist/[username]', params: { username: a.username } })}
            style={({ pressed }) => [{ width: 112, alignItems: 'center', gap: 8, opacity: pressed ? 0.7 : 1 }]}
          >
            <Avatar uri={a.avatarUrl} name={a.firstName} diameter={112} />
            <Text numberOfLines={1} style={[type.bodyStrong, { fontSize: 13 }]}>
              {a.username}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

/** The way onto Сцена from Сцена itself: pick a saved file or a studio track and publish it. */
function PublishBanner() {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tr('Выложить свой трек на Сцену')}
      onPress={() => router.push('/publish/pick')}
      style={({ pressed }) => [styles.banner, styles.publish, { transform: [{ scale: pressed ? 0.98 : 1 }] }]}
    >
      <View style={styles.bannerIcon}>
        <Send size={20} color={studio.onPrimary} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[type.tab, { fontSize: 17, letterSpacing: 0, color: studio.textPrimary }]}>{tr('Выложить трек')}</Text>
        <Text style={[type.caption, { fontSize: 12 }]}>{DJ_ENABLED ? tr('Твой бит, трек или DJ-сет на Сцену') : tr('Твой бит или трек на Сцену')}</Text>
      </View>
      <ChevronRight size={20} color={studio.textSecondary} />
    </Pressable>
  );
}

/** Link to the next tab: everything you do with your own track happens in «Студия». */
function StudioBanner() {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tr('Открыть главную')}
      onPress={() => router.navigate('/')}
      style={({ pressed }) => [styles.banner, { transform: [{ scale: pressed ? 0.98 : 1 }] }]}
    >
      <View style={styles.bannerIcon}>
        <AudioLines size={22} color={studio.onPrimary} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[type.tab, { fontSize: 17, letterSpacing: 0, color: studio.textPrimary }]}>{tr('Своя музыка')}</Text>
        <Text style={[type.caption, { fontSize: 12 }]}>{tr('Открой свои треки на главной')}</Text>
      </View>
      <ChevronRight size={20} color={studio.textSecondary} />
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: GUTTER,
    paddingTop: spacing[2],
    minHeight: 44,
  },
  chips: { paddingHorizontal: GUTTER, paddingTop: spacing[2], paddingBottom: spacing[3] },
  tapes: { position: 'absolute', left: 8, bottom: 8, flexDirection: 'row', gap: 4 },
  content: { paddingHorizontal: GUTTER, paddingTop: spacing[2], paddingBottom: BOTTOM_SPACE },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  quickTile: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    // The cover lies inside the tile with the same gap on all sides (user, 2026-12-25: it was cut off).
    gap: 10,
    paddingLeft: 6,
    paddingRight: 10,
    borderRadius: 16,
    backgroundColor: studio.glass,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: studio.glassEdge,
  },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: studio.textStrong },
  shelfHead: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  cover: {
    width: TILE,
    height: TILE,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: studio.outline,
    borderRadius: 18,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: studio.panel,
  },
  banner: {
    marginTop: spacing[2],
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderRadius: 22,
    backgroundColor: studio.glass,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: studio.glassEdge,
  },
  publish: { marginTop: 0 },
  bannerIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: studio.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
