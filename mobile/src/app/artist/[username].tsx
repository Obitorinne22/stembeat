// An author's public page on Сцена, laid out like the big streaming apps' artist pages (user asked,
// 2026-11-28, with Spotify and SoundCloud screenshots) but in Hella Sound style: a wide header picture
// (or the dotted mask), a round avatar over its edge, followers and listens, follow + play, «Топ треки»
// by listens, then releases, albums, playlists and sets.
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { Camera, ChevronLeft, MoreHorizontal, Pause, Play, Shuffle } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ActionSheetIOS, Alert, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { DotMask } from '@/components/DotMask';
import { CollectionCard, EmptyState, PostCard, PostCover } from '@/components/Scene';
import { useTopInset } from '@/components/useTopInset';
import { Avatar, IconButton, PillButton, Tape } from '@/components/ui';
import { fetchUserCollections, type Collection } from '@/lib/collections';
import { shownPost } from '@/lib/features';
import { compact, plural } from '@/lib/format';
import { setBlocked } from '@/lib/moderation';
import { clock, fetchArtist, setBanner, setFollowing, type ArtistPage, type Post } from '@/lib/scene';
import { playPost, toggleScene, useScenePlayer } from '@/lib/scenePlayer';
import { GUTTER, spacing, studio, type, font, themed, veil, isLight, night } from '@/theme';
import { tr } from '@/lib/i18n';

const TOP_SHORT = 5;
/** «13,4 млн прослушиваний», not «прослушивания»: a shortened number takes the «many» form. */
const countForm = (n: number) => (n >= 1000 ? 5 : n);
const TOP_LONG = 10;

/** DJ sets are hidden for the beta (lib/features.ts): leave set posts out of the page. */
const visible = (p: ArtistPage): ArtistPage => ({ ...p, posts: p.posts.filter(shownPost), top: p.top.filter(shownPost) });

export default function Artist() {
  const { username } = useLocalSearchParams<{ username: string }>();
  const top = useTopInset();
  const [page, setPage] = useState<ArtistPage | null>(null);
  const [missing, setMissing] = useState(false);
  const [cols, setCols] = useState<Collection[]>([]);
  const [allTop, setAllTop] = useState(false);
  const [bannerBusy, setBannerBusy] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { width } = useWindowDimensions();
  const bannerH = Math.round(Math.min(width * 0.68, 320)) + top;

  const nowId = useScenePlayer((s) => s.post?.id ?? null);
  const playing = useScenePlayer((s) => s.playing);

  useEffect(() => {
    let live = true;
    fetchArtist(username)
      .then((p) => {
        if (!live) return;
        if (p) {
          setPage(visible(p));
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
      Alert.alert(tr('Не получилось'), (e as Error).message);
    }
  };

  const unblock = async () => {
    if (!page) return;
    try {
      await setBlocked(page.author.id, false);
      const fresh = await fetchArtist(username);
      if (fresh) setPage(visible(fresh));
    } catch (e) {
      Alert.alert(tr('Не получилось'), (e as Error).message);
    }
  };

  const saveBanner = async (uri: string | null) => {
    if (!page) return;
    setBannerBusy(true);
    try {
      const url = await setBanner(uri);
      setPage((pg) => (pg ? { ...pg, author: { ...pg.author, bannerUrl: url } } : pg));
    } catch (e) {
      Alert.alert(tr('Не получилось'), (e as Error).message);
    } finally {
      setBannerBusy(false);
    }
  };

  const pickBanner = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(tr('Нет доступа к фото'), tr('Разреши доступ к фото в настройках, чтобы поставить обложку профиля.'));
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [16, 11],
      quality: 0.85,
    });
    if (!res.canceled && res.assets[0]) await saveBanner(res.assets[0].uri);
  };

  const bannerMenu = () => {
    if (!page?.author.bannerUrl) return void pickBanner();
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { options: [tr('Выбрать фото'), tr('Убрать обложку'), tr('Отмена')], destructiveButtonIndex: 1, cancelButtonIndex: 2 },
        (i) => (i === 0 ? void pickBanner() : i === 1 ? void saveBanner(null) : undefined),
      );
    } else {
      Alert.alert(tr('Обложка профиля'), undefined, [
        { text: tr('Выбрать фото'), onPress: () => void pickBanner() },
        { text: tr('Убрать'), style: 'destructive', onPress: () => void saveBanner(null) },
        { text: tr('Отмена'), style: 'cancel' },
      ]);
    }
  };

  const replace = (p: Post) =>
    setPage((pg) =>
      pg
        ? {
            ...pg,
            posts: pg.posts.map((x) => (x.id === p.id ? p : x)),
            top: pg.top.map((x) => (x.id === p.id ? p : x)),
          }
        : pg,
    );

  const topList = page ? page.top.slice(0, allTop ? TOP_LONG : TOP_SHORT) : [];
  const ownPlaying = !!page && playing && page.posts.some((p) => p.id === nowId);
  const playAll = (shuffle = false) => {
    if (!page) return;
    if (!shuffle && page.posts.some((p) => p.id === nowId)) return toggleScene();
    const base = page.top.length ? page.top : page.posts;
    const queue = shuffle ? [...base].sort(() => Math.random() - 0.5) : base;
    if (queue[0]) void playPost(queue[0], queue);
  };

  const tracks = page ? page.posts.filter((p) => p.kind === 'track') : [];
  const sets = page ? page.posts.filter((p) => p.kind === 'set') : [];
  const albums = cols.filter((c) => c.kind === 'album');
  const playlists = cols.filter((c) => c.kind === 'playlist');
  const shelfW = Math.min(156, (width - GUTTER * 2 - 14) / 2.3);

  return (
    <View style={{ flex: 1, backgroundColor: studio.backgroundBody }}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 140 }}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={32}
        onScroll={(e) => {
          const past = e.nativeEvent.contentOffset.y > bannerH - top - 40;
          if (past !== scrolled) setScrolled(past);
        }}
      >
        {/* Header picture: the artist's own, or the dotted Hella Sound mask (it pulses while their track plays). */}
        <View style={{ width, height: bannerH, backgroundColor: studio.panel }}>
          {page?.author.bannerUrl ? (
            <Image source={{ uri: page.author.bannerUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} />
          ) : (
            <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', paddingTop: top }]}>
              <DotMask width={width} height={bannerH - top} playing={ownPlaying} />
            </View>
          )}
          <LinearGradient
            pointerEvents="none"
            colors={[isLight() ? veil(0.7) : 'rgba(10,10,10,0.55)', veil(0), veil(0), studio.backgroundBody]}
            locations={[0, 0.3, 0.6, 1]}
            style={StyleSheet.absoluteFill}
          />
          {page?.isMe ? (
            <View style={styles.bannerEdit}>
              <PillButton
                small
                variant="primary"
                label={bannerBusy ? tr('Загружаю…') : page.author.bannerUrl ? tr('Сменить обложку') : tr('Добавить обложку')}
                icon={<Camera size={14} color={studio.textPrimary} />}
                disabled={bannerBusy}
                onPress={bannerMenu}
                // Over the picture: ink text needs paper under it.
                style={isLight() ? { backgroundColor: veil(0.85) } : undefined}
              />
            </View>
          ) : null}
        </View>

        {page ? (
          <View style={{ paddingHorizontal: GUTTER, marginTop: -58 }}>
            <View style={styles.avatarRow}>
              <View style={styles.avatarRing}>
                <Avatar uri={page.author.avatarUrl} name={page.author.firstName} diameter={112} />
              </View>
              {page.posts.length ? <Tape label={tr('Артист')} dark style={{ marginBottom: 10 }} /> : null}
            </View>

            <Text style={[type.display, styles.name]} numberOfLines={2} adjustsFontSizeToFit>
              {page.author.username}
            </Text>
            {page.author.firstName && page.author.firstName.toLowerCase() !== page.author.username.toLowerCase() ? (
              <Text style={[type.caption, { marginTop: 2 }]}>{page.author.firstName}</Text>
            ) : null}

            <Text style={[type.caption, styles.stats]}>
              <Text style={styles.statN}>{compact(page.followers)}</Text>{' '}
              {plural(countForm(page.followers), 'подписчик', 'подписчика', 'подписчиков')}
              {'  ·  '}
              <Text style={styles.statN}>{compact(page.followingCount)}</Text>{' '}
              {plural(countForm(page.followingCount), 'подписка', 'подписки', 'подписок')}
            </Text>
            <Text style={[type.caption, { marginTop: 2 }]}>
              <Text style={styles.statN}>{compact(page.plays)}</Text>{' '}
              {plural(countForm(page.plays), 'прослушивание', 'прослушивания', 'прослушиваний')}
              {'  ·  '}
              <Text style={styles.statN}>{page.posts.length}</Text> {plural(page.posts.length, 'релиз', 'релиза', 'релизов')}
            </Text>

            {page.author.bio ? (
              <Text style={[type.body, { color: studio.textSecondary, marginTop: spacing[3] }]} numberOfLines={4}>
                {page.author.bio}
              </Text>
            ) : null}

            <View style={styles.actions}>
              {page.isMe ? (
                <PillButton label={tr('Редактировать')} variant="outline" onPress={() => router.push('/profile')} />
              ) : page.blocked ? (
                <PillButton label={tr('Разблокировать')} variant="outline" onPress={unblock} />
              ) : (
                <PillButton
                  label={page.following ? tr('Ты подписан') : tr('Подписаться')}
                  variant={page.following ? 'outline' : 'primary'}
                  onPress={follow}
                />
              )}
              {!page.isMe ? (
                <IconButton
                  label={tr('Пожаловаться или заблокировать')}
                  bordered={false}
                  onPress={() =>
                    router.push({ pathname: '/report', params: { profileId: page.author.id, username: page.author.username } })
                  }
                >
                  <MoreHorizontal size={20} color={studio.textPrimary} />
                </IconButton>
              ) : null}
              <View style={{ flex: 1 }} />
              {page.posts.length > 1 ? (
                <IconButton label={tr('Перемешать')} bordered={false} onPress={() => playAll(true)}>
                  <Shuffle size={22} color={studio.textPrimary} />
                </IconButton>
              ) : null}
              {page.posts.length ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={ownPlaying ? tr('Пауза') : tr('Слушать')}
                  onPress={() => playAll()}
                  style={({ pressed }) => [styles.bigPlay, { transform: [{ scale: pressed ? 0.94 : 1 }] }]}
                >
                  {ownPlaying ? (
                    <Pause size={26} color={studio.onPrimary} fill={studio.onPrimary} />
                  ) : (
                    <Play size={26} color={studio.onPrimary} fill={studio.onPrimary} style={{ marginLeft: 3 }} />
                  )}
                </Pressable>
              ) : null}
            </View>

            {page.top.length ? (
              <View style={styles.section}>
                <SectionHead
                  title={tr('Топ треки')}
                  action={page.top.length > TOP_SHORT ? (allTop ? tr('Свернуть') : tr('Все')) : undefined}
                  onAction={() => setAllTop((v) => !v)}
                />
                {topList.map((p, i) => (
                  <TopRow
                    key={p.id}
                    post={p}
                    rank={i + 1}
                    current={p.id === nowId}
                    playing={p.id === nowId && playing}
                    onPress={() => void playPost(p, page.top)}
                  />
                ))}
              </View>
            ) : null}

            {tracks.length > 1 ? (
              <View style={styles.section}>
                <SectionHead title={tr('Релизы')} />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.shelf} contentContainerStyle={styles.shelfIn}>
                  {tracks.map((p) => (
                    <ReleaseTile key={p.id} post={p} width={shelfW} />
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {albums.length ? (
              <View style={styles.section}>
                <SectionHead title={tr('Альбомы')} />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.shelf} contentContainerStyle={styles.shelfIn}>
                  {albums.map((c) => (
                    <CollectionCard key={c.id} item={c} width={shelfW} />
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {playlists.length ? (
              <View style={styles.section}>
                <SectionHead title={tr('Плейлисты')} />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.shelf} contentContainerStyle={styles.shelfIn}>
                  {playlists.map((c) => (
                    <CollectionCard key={c.id} item={c} width={shelfW} />
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {sets.length ? (
              <View style={[styles.section, { gap: 12 }]}>
                <SectionHead title={tr('Сеты')} />
                {sets.map((p) => (
                  <PostCard key={p.id} post={p} queue={sets} onChange={replace} />
                ))}
              </View>
            ) : null}

            {!page.posts.length && !cols.length ? (
              <EmptyState
                title={tr('Пока без релизов')}
                sub={page.isMe ? tr('Выложи трек на Сцену, и он появится здесь.') : tr('Когда автор что-то выложит, оно будет здесь.')}
              />
            ) : null}
          </View>
        ) : (
          <Text style={[type.caption, { textAlign: 'center', marginTop: 24 }]}>{missing ? tr('Такого автора нет.') : tr('Загружаю…')}</Text>
        )}
      </ScrollView>

      {/* Past the header picture a solid bar with the name keeps the back button readable. */}
      <View
        pointerEvents="none"
        style={[styles.bar, { height: top + spacing[2] + 44 + spacing[2], opacity: scrolled ? 1 : 0 }]}
      />
      <View style={[styles.top, { top: top + spacing[2] }]} pointerEvents="box-none">
        <IconButton label={tr('Назад')} onPress={() => router.back()}>
          <ChevronLeft size={20} color={studio.textPrimary} />
        </IconButton>
        {scrolled && page ? (
          <Text numberOfLines={1} style={[type.tab, styles.barName]}>
            {page.author.username}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function SectionHead({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.sectionHead}>
      <Text style={[type.title, { fontSize: 22, lineHeight: 26 }]}>{title}</Text>
      {action ? (
        <Pressable accessibilityRole="button" hitSlop={10} onPress={onAction}>
          <Text style={[type.button, { color: studio.textSecondary, fontSize: 12 }]}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** A «Топ треки» row: rank, square cover, title, ▶ listens · length, ⋯ to the track's page. */
function TopRow({
  post,
  rank,
  current,
  playing,
  onPress,
}: {
  post: Post;
  rank: number;
  current: boolean;
  playing: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tr('{rank}. {title}, {playCount} прослушиваний', { rank, title: post.title, playCount: post.playCount })}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
    >
      <Text style={[type.num, styles.rank, current && { color: studio.textStrong }]}>{rank}</Text>
      <View>
        <PostCover post={post} size={56} radius={14} />
        {current ? (
          <View style={styles.nowBadge}>
            {playing ? <Pause size={16} color={studio.textPrimary} fill={studio.textPrimary} /> : <Play size={16} color={studio.textPrimary} fill={studio.textPrimary} />}
          </View>
        ) : null}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text numberOfLines={1} style={[type.bodyStrong, { fontSize: 16 }, current && { textDecorationLine: 'underline' }]}>
          {post.title}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Play size={11} color={studio.textSecondary} fill={studio.textSecondary} />
          <Text style={[type.caption, { fontVariant: ['tabular-nums'] }]}>
            {compact(post.playCount)} · {clock(post.duration)}
          </Text>
        </View>
      </View>
      <IconButton
        label={tr('Открыть {title}', { title: post.title })}
        bordered={false}
        diameter={36}
        onPress={() => router.push({ pathname: '/post/[id]', params: { id: post.id } })}
      >
        <MoreHorizontal size={18} color={studio.textSecondary} />
      </IconButton>
    </Pressable>
  );
}

/** A release in the horizontal shelf: square cover, title, year · listens. */
function ReleaseTile({ post, width }: { post: Post; width: number }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={post.title}
      onPress={() => router.push({ pathname: '/post/[id]', params: { id: post.id } })}
      style={({ pressed }) => [{ width, gap: 6, transform: [{ scale: pressed ? 0.97 : 1 }] }]}
    >
      <PostCover post={post} size={width} radius={18} />
      <Text numberOfLines={1} style={[type.bodyStrong, { fontSize: 15 }]}>
        {post.title}
      </Text>
      <Text numberOfLines={1} style={[type.caption, { fontSize: 12 }]}>
        {new Date(post.createdAt).getFullYear()}{' '}{tr('· Трек')}
      </Text>
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  top: { position: 'absolute', left: GUTTER, right: GUTTER, flexDirection: 'row', alignItems: 'center', gap: 12 },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    backgroundColor: studio.backgroundBody,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: studio.hairline,
  },
  barName: { flex: 1, color: studio.textPrimary, fontSize: 16 },
  bannerEdit: { position: 'absolute', right: GUTTER, bottom: 70 },
  avatarRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  avatarRing: { borderRadius: 60, padding: 4, backgroundColor: studio.backgroundBody },
  name: { fontSize: 40, lineHeight: 44, marginTop: spacing[3] },
  stats: { marginTop: spacing[2] },
  statN: { ...font.bold, color: studio.textPrimary },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: spacing[5] },
  bigPlay: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: studio.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: { marginTop: spacing[8] },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: spacing[3] },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 },
  rank: { width: 18, textAlign: 'center', color: studio.textSecondary },
  nowBadge: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(10,10,10,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 2,
  },
  shelf: { marginHorizontal: -GUTTER },
  shelfIn: { paddingHorizontal: GUTTER, gap: 14 },
}));
