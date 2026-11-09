// «Сцена»: new releases from members. Tabs: new, following, DJ sets, open stems.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/AppHeader';
import { Chips, EmptyState, PostCard } from '@/components/Scene';
import { BOTTOM_SPACE } from '@/components/TabBar';
import { useAuth } from '@/lib/auth';
import { fetchFeed, sceneAvailable, type FeedTab, type Post } from '@/lib/scene';
import { GUTTER, spacing, studio, type } from '@/theme';

const TABS: { id: FeedTab; label: string }[] = [
  { id: 'new', label: 'Новое' },
  { id: 'following', label: 'Подписки' },
  { id: 'sets', label: 'Сеты' },
  { id: 'stems', label: 'Открытые стемы' },
];

export default function Scene() {
  const [tab, setTab] = useState<FeedTab>('new');
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const signedIn = useAuth((s) => !!s.user && s.user.provider !== 'demo');

  const load = useCallback(async (t: FeedTab) => {
    if (!sceneAvailable()) {
      setPosts([]);
      setError('Сцена работает, когда приложение подключено к серверу.');
      return;
    }
    try {
      setError(null);
      setPosts(await fetchFeed(t));
    } catch (e) {
      setError((e as Error).message);
      setPosts((p) => p ?? []);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load(tab);
    }, [load, tab]),
  );

  const change = (t: FeedTab) => {
    setTab(t);
    setPosts(null);
  };

  const replace = (p: Post) => setPosts((list) => list?.map((x) => (x.id === p.id ? p : x)) ?? null);

  const empty =
    error != null ? (
      <EmptyState title="Не загрузилось" sub={error} />
    ) : posts == null ? (
      <Text style={[type.caption, { textAlign: 'center', paddingVertical: 40 }]}>Загружаю…</Text>
    ) : tab === 'following' && !signedIn ? (
      <EmptyState title="Войди в аккаунт" sub="Подписывайся на авторов, и их новинки появятся здесь." />
    ) : tab === 'following' ? (
      <EmptyState title="Пока пусто" sub="Подпишись на авторов в «Новом» или через поиск." />
    ) : (
      <EmptyState
        title="Здесь будут новинки"
        sub="Выложи свой трек: открой его в Студии и нажми «Выложить». Публикуется только своя музыка."
      />
    );

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1 }}>
      <FlatList
        data={posts ?? []}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ paddingHorizontal: GUTTER, paddingTop: spacing[2], paddingBottom: BOTTOM_SPACE, gap: 12 }}
        ListHeaderComponent={
          <View style={{ gap: 14, marginBottom: 4 }}>
            <AppHeader title="Сцена" />
            <Chips options={TABS} value={tab} onChange={change} />
          </View>
        }
        ListEmptyComponent={empty}
        renderItem={({ item }) => <PostCard post={item} queue={posts ?? []} onChange={replace} />}
        refreshControl={
          <RefreshControl
            tintColor={studio.textSecondary}
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await load(tab);
              setRefreshing(false);
            }}
          />
        }
      />
    </SafeAreaView>
  );
}
