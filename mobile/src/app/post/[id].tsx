// A published track or DJ set. The cover sits behind a frosted glass panel that overlaps it, like the
// user's reference (a bright shape under a glass card). Sets show their tracklist: tap a line to jump.
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { Heart, ListPlus, MoreHorizontal, Pause, Play, Trash2 } from 'lucide-react-native';
import { use, useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Backdrop } from '@/components/Backdrop';
import { Glass } from '@/components/Glass';
import { RepeatButton, ShuffleButton } from '@/components/PlayModeButtons';
import { SwipeTrack } from '@/components/SwipeTrack';
import { ArtistName, AuthorRow, Tag, toggleLike } from '@/components/Scene';
import { Grabber } from '@/components/Grabber';
import { PullPreview, PullScreen, PullScroll, PullStrip, usePull } from '@/components/pull';
import { useTopInset } from '@/components/useTopInset';
import { IconButton, PillButton } from '@/components/ui';
import { takeBeat } from '@/lib/beats';
import { expectTrack } from '@/lib/dj';
import { DJ_ENABLED } from '@/lib/features';
import { Waveform } from '@/components/Waveform';
import { useAuth } from '@/lib/auth';
import { clock, deletePost, fetchCredit, fetchPost, type Credit, type Post } from '@/lib/scene';
import { fetchRights, HIDDEN_REASON, KIND_LABEL, setOpenStems, type PostRights } from '@/lib/rights';
import { Toggle } from '@/components/Toggle';
import { pauseScene, playPost, seekScene, skipScene, skipSceneBack, useScenePlayer } from '@/lib/scenePlayer';
import { GUTTER, spacing, stem, studio, type, themed, shine } from '@/theme';
import { CoverDisc } from '@/components/CoverDisc';
import { postSeed } from '@/lib/artSeed';
import { tr } from '@/lib/i18n';

export default function PostScreen() {
  const { id, up } = useLocalSearchParams<{ id: string; up?: string }>();
  return <PostPanel id={id} up={up === '1'} />;
}

/** `up`: pulled up from the mini-player, so already in its place (components/PullUp.tsx). */
export function PostPanel({ id, up }: { id: string; up?: boolean }) {
  const preview = use(PullPreview);
  const top = useTopInset();
  const pull = usePull(undefined, undefined, up);
  const [post, setPost] = useState<Post | null>(() => {
    const s = useScenePlayer.getState();
    return s.post?.id === id ? s.post : (s.queue.find((p) => p.id === id) ?? null);
  });
  const [missing, setMissing] = useState(false);
  /** The open beat this song was recorded over (posts.based_on), shown as «Бит: …». */
  const [credit, setCredit] = useState<Credit | null>(null);
  const [taking, setTaking] = useState<'studio' | 'dj' | null>(null);
  /** Rights label, hidden state, verification (lib/rights.ts); null before the migration. */
  const [rights, setRights] = useState<PostRights | null>(null);
  const myId = useAuth((s) => s.user?.id);
  const isCurrent = useScenePlayer((s) => s.post?.id === id);
  const playing = useScenePlayer((s) => s.post?.id === id && s.playing);
  const position = useScenePlayer((s) => (s.post?.id === id ? s.position : 0));
  const duration = useScenePlayer((s) => (s.post?.id === id ? s.duration : 0));

  // The player moved on from this post (end, swipe, lock screen, headphones): follow it.
  useEffect(
    () =>
      useScenePlayer.subscribe((s, prev) => {
        if (!preview && prev.post?.id === id && s.post && s.post.id !== id) {
          setPost(s.post);
          router.setParams({ id: s.post.id });
        }
      }),
    [id, preview],
  );

  useEffect(() => {
    if (preview) return;
    let live = true;
    fetchPost(id)
      .then((p) => {
        if (!live) return;
        if (p) setPost(p);
        else setMissing(true);
      })
      .catch(() => {});
    fetchCredit(id)
      .then((c) => {
        if (live) setCredit(c);
      })
      .catch(() => {});
    fetchRights(id)
      .then((r) => {
        if (live) setRights(r);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [id, preview]);

  if (!post) {
    return (
      <PullScreen pull={pull} style={styles.center}>
        {/* A post that never loads must still be closable. */}
        <Grabber onClose={pull.close} style={{ position: 'absolute', top }} />
        <Text style={type.caption}>{missing ? tr('Трек удалён или недоступен.') : tr('Загружаю…')}</Text>
      </PullScreen>
    );
  }

  const total = duration || post.duration || 0;
  const nowIndex = post.tracklist.reduce((acc, t, i) => (position >= t.at ? i : acc), -1);

  // «Сцена» = open beats: take this one into the Studio or onto the console.
  const take = async (goal: 'studio' | 'dj') => {
    if (taking) return;
    setTaking(goal);
    const trackId = await takeBeat(post);
    setTaking(null);
    if (!trackId) return;
    pauseScene();
    if (goal === 'studio') {
      router.push({
        pathname: '/processing/[id]',
        params: { id: trackId, then: 'studio' },
      });
    } else {
      expectTrack('A', trackId);
      router.push('/dj');
    }
  };

  const remove = () =>
    Alert.alert(tr('Удалить со Сцены?'), tr('Трек пропадёт из ленты и профиля. В твоей Студии он останется.'), [
      { text: tr('Отмена'), style: 'cancel' },
      {
        text: tr('Удалить'),
        style: 'destructive',
        onPress: async () => {
          try {
            if (isCurrent) pauseScene();
            await deletePost(post);
            pull.close();
          } catch (e) {
            Alert.alert(tr('Не удалось удалить'), (e as Error).message);
          }
        },
      },
    ]);

  return (
    <PullScreen pull={pull}>
      <Backdrop uri={post.coverUrl} seed={postSeed(post.id)} />
      <PullScroll contentContainerStyle={{ paddingTop: top + 64, paddingBottom: 48 }}>
        <SwipeTrack style={styles.art} onNext={skipScene} onPrev={skipSceneBack} disabled={!isCurrent}>
          {post.coverUrl ? (
            <>
              <Image
                source={{ uri: post.coverUrl }}
                style={styles.halo}
                contentFit="cover"
                transition={200}
                blurRadius={60}
              />
              <Image source={{ uri: post.coverUrl }} style={styles.cover} contentFit="cover" transition={200} />
            </>
          ) : (
            <CoverDisc size={240} />
          )}
        </SwipeTrack>

        {/* The glass panel overlaps the bottom of the cover, so the cover frosts through it. */}
        <Glass strong glow={playing} intensity={60} style={styles.panel}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {post.kind === 'set' ? <Tag label={tr('диджей-сет')} color={stem.bass} /> : null}
            {post.openStems ? <Tag label={tr('открытые стемы')} color={studio.textPrimary} /> : null}
            {post.genre ? <Tag label={post.genre} /> : null}
          </View>
          <Text style={[type.title, { fontSize: 26, lineHeight: 30 }]}>{post.title}</Text>
          <Text numberOfLines={1} style={[type.caption, { fontSize: 15 }]}>
            <ArtistName username={post.author.username} />
          </Text>
          <Text style={type.mono}>
            {[post.bpm ? `${post.bpm} BPM` : null, clock(post.duration)].filter(Boolean).join(' · ')}
          </Text>

          <View style={styles.transport}>
            <ShuffleButton />
            <IconButton label={playing ? tr('Пауза') : tr('Играть')} filled diameter={52} onPress={() => playPost(post)}>
              {playing ? (
                <Pause size={20} color={studio.onPrimary} fill={studio.onPrimary} />
              ) : (
                <Play size={20} color={studio.onPrimary} fill={studio.onPrimary} />
              )}
            </IconButton>
            <Waveform
              seed={post.id}
              position={position}
              duration={total}
              onSeek={(s) => {
                if (isCurrent) seekScene(s);
              }}
            />
            <RepeatButton />
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={post.liked ? tr('Убрать лайк') : tr('Нравится')}
              onPress={() => toggleLike(post, setPost)}
              hitSlop={8}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
            >
              <Heart
                size={22}
                color={post.liked ? stem.vocals : studio.textSecondary}
                fill={post.liked ? stem.vocals : 'transparent'}
              />
              <Text style={[type.num, { color: studio.textSecondary }]}>{post.likeCount}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={tr('Добавить в плейлист')}
              onPress={() =>
                router.push({
                  pathname: '/collect/[postId]',
                  params: { postId: post.id },
                })
              }
              hitSlop={8}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
            >
              <ListPlus size={21} color={studio.textSecondary} />
              <Text style={[type.caption, { fontSize: 13 }]}>{tr('В плейлист')}</Text>
            </Pressable>
            {myId === post.author.id ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={tr('Удалить со Сцены')}
                onPress={remove}
                hitSlop={8}
                style={{ marginLeft: 'auto' }}
              >
                <Trash2 size={20} color={studio.textSecondary} />
              </Pressable>
            ) : null}
          </View>
        </Glass>

        {credit ? (
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push({ pathname: '/post/[id]', params: { id: credit.id } })}
            style={{ paddingHorizontal: GUTTER, marginTop: spacing[3] }}
          >
            <Text numberOfLines={1} style={[type.caption, { fontSize: 13, color: studio.textPrimary }]}>
              {tr('Бит:')}{' '}{credit.username} — {credit.title}
            </Text>
          </Pressable>
        ) : null}

        {rights && rights.rightsKind === 'derived' && rights.original ? (
          <Text numberOfLines={2} style={[type.caption, { fontSize: 13, paddingHorizontal: GUTTER, marginTop: spacing[3] }]}>
            {tr('На основе:')} {rights.original}
          </Text>
        ) : null}

        {rights && myId === post.author.id ? (
          <RightsCard
            postId={post.id}
            rights={rights}
            onOpen={(open) => {
              setRights({ ...rights, openStems: open });
              setPost({ ...post, openStems: open });
            }}
          />
        ) : null}

        {post.openStems && post.kind === 'track' ? (
          <View style={styles.beat}>
            <Text style={[type.caption, { fontSize: 12 }]}>
              {DJ_ENABLED
                ? tr('Открытый бит: можно записать на нём свой куплет или свести на пульте.')
                : tr('Открытый бит: можно записать на нём свой куплет.')}{' '}
              {tr('Трек на нём будет подписан «Бит:')}{' '}
              {post.author.username}».
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <PillButton
                  label={taking === 'studio' ? tr('Скачиваю…') : tr('Записать на этот бит')}
                  variant="solid"
                  disabled={!!taking}
                  onPress={() => void take('studio')}
                />
              </View>
              {DJ_ENABLED && (
                <PillButton
                  label={taking === 'dj' ? tr('Скачиваю…') : tr('На деку')}
                  disabled={!!taking}
                  onPress={() => void take('dj')}
                />
              )}
            </View>
          </View>
        ) : null}

        <View style={{ paddingHorizontal: GUTTER, marginTop: spacing[4] }}>
          <AuthorRow author={post.author} />
        </View>

        {post.kind === 'set' && post.tracklist.length > 0 && (
          <View style={{ paddingHorizontal: GUTTER, marginTop: spacing[4], gap: 4 }}>
            <Text style={type.label}>{tr('Треклист ·')}{' '}{post.tracklist.length}</Text>
            {post.tracklist.map((t, i) => {
              const now = isCurrent && i === nowIndex;
              return (
                <Pressable
                  key={`${t.at}-${i}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${clock(t.at)} ${t.artist} ${t.title}`}
                  onPress={async () => {
                    if (!isCurrent) await playPost(post);
                    seekScene(t.at);
                  }}
                  style={[styles.tlRow, now && styles.tlNow]}
                >
                  <Text
                    style={[
                      type.num,
                      {
                        width: 64,
                        fontSize: 13,
                        color: now ? stem.bass : studio.textSecondary,
                      },
                    ]}
                  >
                    {clock(t.at)}
                  </Text>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={1} style={[type.bodyStrong, { fontSize: 14 }]}>
                      {t.title}
                    </Text>
                    {t.artist ? (
                      <Text numberOfLines={1} style={[type.caption, { fontSize: 12 }]}>
                        {t.artist}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </PullScroll>

      <PullStrip pull={pull} style={[styles.top, { top }]}>
        <View pointerEvents="box-none" style={styles.grab}>
          <Grabber onClose={pull.close} />
        </View>
        {post.author.id !== myId ? (
          <IconButton
            label={tr('Пожаловаться или заблокировать')}
            onPress={() =>
              router.push({
                pathname: '/report',
                params: {
                  postId: post.id,
                  profileId: post.author.id,
                  username: post.author.username,
                },
              })
            }
          >
            <MoreHorizontal size={18} color={studio.textPrimary} />
          </IconButton>
        ) : null}
      </PullStrip>
    </PullScreen>
  );
}

/** What the author sees on their own post: why it is hidden, its rights label, verification, and the
 *  switch that lets others record over it. */
function RightsCard({ postId, rights, onOpen }: { postId: string; rights: PostRights; onOpen: (open: boolean) => void }) {
  const canOpen = rights.rightsKind === 'own' || rights.rightsKind === 'licensed';
  const toggle = (open: boolean) => {
    onOpen(open);
    setOpenStems(postId, open).catch((e) => {
      onOpen(!open);
      Alert.alert(tr('Не получилось'), (e as Error).message);
    });
  };
  return (
    <View style={styles.rightsCard}>
      {rights.hidden && rights.hiddenReason ? (
        <Text style={[type.caption, { color: studio.textPrimary }]}>{tr(HIDDEN_REASON[rights.hiddenReason])}</Text>
      ) : null}
      <Text style={[type.caption, { fontSize: 12 }]}>
        {tr(KIND_LABEL[rights.rightsKind])}
        {' · '}
        {rights.verified
          ? tr('права подтверждены')
          : canOpen
            ? tr('права не подтверждены, монетизации пока нет')
            : tr('без монетизации')}
      </Text>
      {canOpen && !rights.verified ? (
        <PillButton small label={tr('Подтвердить права')} variant="outline" onPress={() => router.push({ pathname: '/rights', params: { postId } })} />
      ) : null}
      {canOpen ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 }}>
          <Text style={[type.caption, { flex: 1, color: studio.textPrimary }]}>{tr('Можно записывать на этот трек')}</Text>
          <Toggle value={rights.openStems} onValueChange={toggle} accessibilityLabel={tr('Можно записывать на этот трек')} />
        </View>
      ) : null}
      {rights.hidden ? (
        <PillButton small label={tr('Нарушения и жалобы')} variant="outline" onPress={() => router.push('/standing')} />
      ) : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: studio.backgroundBody,
  },
  top: {
    position: 'absolute',
    left: 0,
    right: 0,
    minHeight: 56,
    paddingTop: spacing[2],
    paddingHorizontal: GUTTER,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  // Full width and centred: a percent `left` is counted without the padding and lands off centre.
  grab: { position: 'absolute', top: 2, left: 0, right: 0, alignItems: 'center' },
  art: { alignItems: 'center', justifyContent: 'center', height: 280 },
  halo: {
    position: 'absolute',
    width: 320,
    height: 320,
    borderRadius: 160,
    opacity: 0.45,
  },
  cover: { width: 260, height: 260, borderRadius: 24 },
  panel: {
    marginHorizontal: GUTTER,
    marginTop: -24,
    borderRadius: 28,
    padding: 18,
    gap: 10,
  },
  rightsCard: {
    gap: 8,
    marginHorizontal: GUTTER,
    marginTop: spacing[3],
    padding: spacing[4],
    borderRadius: 18,
    borderWidth: 1,
    borderColor: studio.hairline,
  },
  beat: { marginHorizontal: GUTTER, marginTop: spacing[4], gap: 10 },
  transport: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    marginTop: 4,
  },
  tlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 14,
  },
  tlNow: {
    backgroundColor: shine(0.08),
    borderWidth: 1,
    borderColor: shine(0.16),
  },
}));
