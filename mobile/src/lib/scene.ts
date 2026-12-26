// «Сцена»: published tracks and DJ sets in Supabase (tables posts, likes, follows; buckets tracks,
// covers). Reading is open to everyone; publishing, likes and follows need sign-in.
// Every post carries a rights label and goes through the check before publishing (lib/rights.ts).
import { useAuth } from './auth';
import { coverUri, exportUri, renderMix } from './files';
import { localBytes } from './bytes';
import { supabase } from './supabase';
import type { Track, TrackExport } from './store';
import { tr } from '@/lib/i18n';
import { checkBeforePublish, RULES_VERSION, type RightsKind } from './rights';

export type TracklistItem = { at: number; title: string; artist: string };

export type Author = { id: string; username: string; firstName: string; avatarUrl: string | null };

export type Post = {
  id: string;
  kind: 'track' | 'set';
  title: string;
  genre: string | null;
  bpm: number | null;
  duration: number | null;
  audioUrl: string;
  coverUrl: string | null;
  openStems: boolean;
  tracklist: TracklistItem[];
  likeCount: number;
  /** Listens (30 s or more). 0 until the artist-page migration is applied. */
  playCount: number;
  createdAt: string;
  author: Author;
  liked: boolean;
};

export type FeedTab = 'new' | 'following' | 'sets' | 'stems';

export class SceneError extends Error {}

export const POST_COLS =
  'id,kind,title,genre,bpm,duration,audio_path,cover_path,open_stems,tracklist,like_count,created_at,author:profiles!posts_user_id_fkey(id,username,first_name,avatar_url)';

export type Row = {
  id: string;
  kind: 'track' | 'set';
  title: string;
  genre: string | null;
  bpm: number | null;
  duration: number | null;
  audio_path: string;
  cover_path: string | null;
  open_stems: boolean;
  tracklist: TracklistItem[] | null;
  like_count: number;
  play_count?: number | null;
  created_at: string;
  author: { id: string; username: string; first_name: string; avatar_url: string | null } | null;
};

export function db() {
  if (!supabase) throw new SceneError(tr('Сцена работает, когда приложение подключено к серверу'));
  return supabase;
}

export const sceneAvailable = () => !!supabase;

export function me(): string | null {
  const u = useAuth.getState().user;
  return u && u.provider !== 'demo' ? u.id : null;
}

function publicUrl(bucket: 'tracks' | 'covers', path: string | null) {
  if (!path) return null;
  return db().storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

let blocked: Set<string> | null = null;
let blockedFor: string | null = null;

/** Ids of authors the signed-in user blocked (cached; empty when signed out or before the migration). */
export async function blockedIds(): Promise<Set<string>> {
  const uid = me();
  if (!uid) return new Set();
  if (blocked && blockedFor === uid) return blocked;
  const { data, error } = await db().from('blocks').select('blocked_id').eq('blocker_id', uid);
  blocked = new Set(error ? [] : (data ?? []).map((b: { blocked_id: string }) => b.blocked_id));
  blockedFor = uid;
  return blocked;
}

export function forgetBlocks() {
  blocked = null;
  blockedFor = null;
}

export async function toPosts(rows: Row[]): Promise<Post[]> {
  const uid = me();
  const hide = await blockedIds();
  rows = rows.filter((r) => !r.author || !hide.has(r.author.id));
  let liked = new Set<string>();
  if (uid && rows.length) {
    const { data } = await db()
      .from('likes')
      .select('post_id')
      .eq('user_id', uid)
      .in(
        'post_id',
        rows.map((r) => r.id),
      );
    liked = new Set((data ?? []).map((l: { post_id: string }) => l.post_id));
  }
  return rows
    .filter((r) => r.author)
    .map((r) => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      genre: r.genre,
      bpm: r.bpm,
      duration: r.duration,
      audioUrl: publicUrl('tracks', r.audio_path)!,
      coverUrl: publicUrl('covers', r.cover_path),
      openStems: r.open_stems,
      tracklist: Array.isArray(r.tracklist) ? r.tracklist : [],
      likeCount: r.like_count,
      playCount: Number(r.play_count ?? 0),
      createdAt: r.created_at,
      author: {
        id: r.author!.id,
        username: r.author!.username,
        firstName: r.author!.first_name,
        avatarUrl: r.author!.avatar_url,
      },
      liked: liked.has(r.id),
    }));
}

export async function fetchFeed(tab: FeedTab): Promise<Post[]> {
  let q = db().from('posts').select(POST_COLS).order('created_at', { ascending: false }).limit(40);
  if (tab === 'sets') q = q.eq('kind', 'set');
  if (tab === 'stems') q = q.eq('open_stems', true);
  if (tab === 'following') {
    const uid = me();
    if (!uid) return [];
    const { data: f } = await db().from('follows').select('followee_id').eq('follower_id', uid);
    const ids = (f ?? []).map((x: { followee_id: string }) => x.followee_id);
    if (!ids.length) return [];
    q = q.in('user_id', ids);
  }
  const { data, error } = await q;
  if (error) throw new SceneError(tr('Не удалось загрузить ленту'));
  return toPosts((data ?? []) as unknown as Row[]);
}

export async function fetchPost(id: string): Promise<Post | null> {
  const { data, error } = await db().from('posts').select(POST_COLS).eq('id', id).maybeSingle();
  if (error) throw new SceneError(tr('Не удалось загрузить трек'));
  if (!data) return null;
  return (await toPosts([data as unknown as Row]))[0] ?? null;
}

const like = (s: string) => `%${s.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;

type Person = { id: string; username: string; first_name: string; avatar_url: string | null };

/** People by nickname or name, typos forgiven, closest first (database function search_people). */
async function searchPeople(q: string): Promise<Person[]> {
  const name = q.replace(/^@/, '').trim();
  if (name.length < 2) return [];
  const res = await db().rpc('search_people', { q: name });
  if (!res.error) return (res.data ?? []) as Person[];
  // The database does not have the function yet: plain «contains». Quoted, so a comma or a bracket
  // in the query stays text and does not break the filter.
  const pattern = `"${like(name).replace(/["\\]/g, (c) => `\\${c}`)}"`;
  const plain = await db()
    .from('profiles')
    .select('id,username,first_name,avatar_url')
    .or(`username.ilike.${pattern},first_name.ilike.${pattern}`)
    .limit(12);
  if (plain.error) throw new SceneError(tr('Поиск не сработал, попробуй ещё раз'));
  return (plain.data ?? []) as Person[];
}

export async function search(query: string): Promise<{ people: Author[]; posts: Post[] }> {
  const q = query.trim();
  if (q.length < 2) return { people: [], posts: [] };
  const [people, posts] = await Promise.all([
    searchPeople(q),
    db().from('posts').select(POST_COLS).ilike('title', like(q)).order('like_count', { ascending: false }).limit(20),
  ]);
  if (posts.error) throw new SceneError(tr('Поиск не сработал, попробуй ещё раз'));
  const hide = await blockedIds();
  return {
    people: people
      .filter((p) => !hide.has(p.id))
      .map((p) => ({ id: p.id, username: p.username, firstName: p.first_name, avatarUrl: p.avatar_url })),
    posts: await toPosts((posts.data ?? []) as unknown as Row[]),
  };
}

export type ArtistPage = {
  author: Author & { bio: string | null; bannerUrl: string | null };
  /** Newest first. */
  posts: Post[];
  /** Most played first (by likes while play counts are missing). */
  top: Post[];
  followers: number;
  followingCount: number;
  plays: number;
  following: boolean;
  isMe: boolean;
  blocked: boolean;
};

/** Run a select with the new artist-page columns, or without them before the migration is applied. */
async function withFallback<T>(
  run: (extra: boolean) => PromiseLike<{ data: T | null; error: unknown }>,
): Promise<{ data: T | null; error: unknown }> {
  const first = await run(true);
  return first.error ? run(false) : first;
}

export async function fetchArtist(username: string): Promise<ArtistPage | null> {
  const { data: p, error } = await withFallback((extra) =>
    db()
      .from('profiles')
      .select(extra ? 'id,username,first_name,avatar_url,bio,banner_url' : 'id,username,first_name,avatar_url,bio')
      .eq('username', username)
      .maybeSingle(),
  );
  if (error) throw new SceneError(tr('Не удалось загрузить профиль'));
  if (!p) return null;
  const prof = p as unknown as {
    id: string;
    username: string;
    first_name: string;
    avatar_url: string | null;
    bio: string | null;
    banner_url?: string | null;
  };
  const uid = me();
  const [posts, followers, followingCount, mine] = await Promise.all([
    withFallback((extra) =>
      db()
        .from('posts')
        .select(extra ? `${POST_COLS},play_count` : POST_COLS)
        .eq('user_id', prof.id)
        .order('created_at', { ascending: false })
        .limit(100),
    ),
    db().from('follows').select('follower_id', { count: 'exact', head: true }).eq('followee_id', prof.id),
    db().from('follows').select('followee_id', { count: 'exact', head: true }).eq('follower_id', prof.id),
    uid
      ? db().from('follows').select('follower_id').eq('follower_id', uid).eq('followee_id', prof.id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const list = await toPosts((posts.data ?? []) as unknown as Row[]);
  const top = [...list]
    .filter((x) => x.kind === 'track')
    .sort((a, b) => b.playCount - a.playCount || b.likeCount - a.likeCount || b.createdAt.localeCompare(a.createdAt));
  return {
    author: {
      id: prof.id,
      username: prof.username,
      firstName: prof.first_name,
      avatarUrl: prof.avatar_url,
      bio: prof.bio,
      bannerUrl: prof.banner_url ?? null,
    },
    posts: list,
    top,
    followers: followers.count ?? 0,
    followingCount: followingCount.count ?? 0,
    plays: list.reduce((n, x) => n + x.playCount, 0),
    following: !!mine.data,
    isMe: uid === prof.id,
    blocked: (await blockedIds()).has(prof.id),
  };
}

/** One listen of a published post (the player calls it after 30 s). Silent: counting never blocks playback. */
export async function countPlay(postId: string) {
  if (!supabase) return;
  try {
    await supabase.rpc('count_play', { p_post: postId });
  } catch {
    // Offline or the migration is not applied yet: skip this listen.
  }
}

/** Set (or remove, with null) the wide picture at the top of my artist page. Returns its URL. */
export async function setBanner(localUri: string | null): Promise<string | null> {
  const uid = requireUser();
  let url: string | null = null;
  if (localUri) {
    const body = await localBytes(localUri);
    const path = `${uid}/banner-${Date.now()}.jpg`;
    const up = await db().storage.from('avatars').upload(path, body, { contentType: 'image/jpeg', upsert: true });
    if (up.error) throw new SceneError(tr('Не удалось загрузить обложку'));
    url = db().storage.from('avatars').getPublicUrl(path).data.publicUrl;
  }
  const { error } = await db().from('profiles').update({ banner_url: url }).eq('id', uid);
  if (error) {
    throw new SceneError(
      error.message.includes('banner_url') ? tr('Обложка профиля заработает после обновления базы') : tr('Не удалось сохранить обложку'),
    );
  }
  return url;
}

export function requireUser(): string {
  const uid = me();
  if (!supabase || !uid) throw new SceneError(tr('Войди в аккаунт, чтобы лайкать, подписываться и публиковать'));
  return uid;
}

export async function setLiked(postId: string, liked: boolean) {
  const uid = requireUser();
  const res = liked
    ? await db().from('likes').upsert({ user_id: uid, post_id: postId }, { ignoreDuplicates: true })
    : await db().from('likes').delete().eq('user_id', uid).eq('post_id', postId);
  if (res.error) throw new SceneError(tr('Не получилось, попробуй ещё раз'));
}

export async function setFollowing(authorId: string, follow: boolean) {
  const uid = requireUser();
  const res = follow
    ? await db().from('follows').upsert({ follower_id: uid, followee_id: authorId }, { ignoreDuplicates: true })
    : await db().from('follows').delete().eq('follower_id', uid).eq('followee_id', authorId);
  if (res.error) throw new SceneError(tr('Не получилось, попробуй ещё раз'));
}

export type PublishInput = {
  track: Track;
  title: string;
  kind: 'track' | 'set';
  genre: string;
  openStems: boolean;
  tracklist: TracklistItem[];
  /** A file already saved in Медиатека → Готовые: it goes up as is, nothing is rendered again. */
  file?: TrackExport;
  /** Rights label (lib/rights.ts), the original it is based on, the exact text of the ticked box. */
  rightsKind: RightsKind;
  original?: string;
  statement: string;
};

/** review: looks like another account's post on «Сцена», hidden until a person looks at it. */
export type Published = { postId: string; file: TrackExport; rendered: boolean; review: boolean };

/**
 * Render the current mix to MP3, upload it with the cover and create the post.
 * The audio is the same file «Сохранить» makes, so what you hear is what gets published.
 */
export async function publish(input: PublishInput, onStage?: (s: string) => void): Promise<Published> {
  const uid = requireUser();
  const { track } = input;
  let e = input.file && exportUri(input.file) ? input.file : null;
  const rendered = !e;
  if (!e) {
    onStage?.(tr('Собираю микс'));
    e = await renderMix(track, 'mp3');
  }
  const local = exportUri(e);
  if (!local) throw new SceneError(tr('Файл микса не найден'));
  // A saved file keeps its own type: a demo or a video's sound can be M4A, not MP3.
  const named = (/\.([a-z0-9]+)$/i.exec(e.file)?.[1] ?? '').toLowerCase();
  const ext = ['mp3', 'wav', 'm4a', 'aac', 'mp4'].includes(named) ? named : e.format === 'wav' ? 'wav' : 'mp3';
  const mime: Record<string, string> = { mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac' };
  const stamp = Date.now().toString(36);
  // The server fingerprints the file, compares it with «Сцена», uploads it and signs a receipt
  // the database checks (lib/rights.ts). An older server without the check: upload it here.
  onStage?.(tr('Проверяю трек'));
  const checked = await checkBeforePublish(
    { uri: local, name: `mix.${ext}`, mimeType: mime[ext] },
    input.rightsKind,
    input.rightsKind === 'open_beat' ? track.basedOn?.postId : null,
  );
  const audioPath = checked?.audioPath ?? `${uid}/${stamp}.${ext}`;
  if (!checked) {
    onStage?.(tr('Загружаю трек'));
    const audio = await localBytes(local);
    const up = await db()
      .storage.from('tracks')
      .upload(audioPath, audio, { contentType: mime[ext] });
    if (up.error) throw new SceneError(up.error.message.includes('size') ? tr('Файл слишком большой (до 50 МБ)') : tr('Не удалось загрузить трек'));
  }

  let coverPath: string | null = null;
  const cover = (input.file ? coverUri({ cover: input.file.cover }) : null) ?? coverUri(track);
  if (cover) {
    onStage?.(tr('Загружаю обложку'));
    coverPath = `${uid}/${stamp}.jpg`;
    const img = await localBytes(cover);
    const c = await db().storage.from('covers').upload(coverPath, img, { contentType: 'image/jpeg' });
    if (c.error) coverPath = null;
  }

  onStage?.(tr('Публикую'));
  const row = {
    user_id: uid,
    kind: input.kind,
    title: input.title.trim().slice(0, 80),
    genre: input.genre.trim() ? input.genre.trim().slice(0, 30) : null,
    bpm: track.bpm ? Math.round(track.bpm) : null,
    duration: track.duration,
    audio_path: audioPath,
    cover_path: coverPath,
    open_stems: input.kind === 'track' && input.openStems,
    tracklist: input.kind === 'set' ? input.tracklist : [],
    rights_confirmed: true,
  };
  const rights = {
    rights_kind: input.rightsKind,
    original: input.original?.trim() ? input.original.trim().slice(0, 200) : null,
    rules_version: RULES_VERSION,
    rights_statement: input.statement.slice(0, 400),
    ...(checked ? { check_receipt: checked.receipt } : {}),
  };
  const insert = (r: Record<string, unknown>) => db().from('posts').insert(r).select('id').single();
  // A song over an open beat credits it. Before the open-beats or the rights migration the columns
  // are missing: then it goes up without them rather than not at all.
  const credit = track.basedOn ? { based_on: track.basedOn.postId } : {};
  let { data, error } = await insert({ ...row, ...credit, ...rights });
  if (error && /(column|Could not find).*'?(rights_kind|rules_version|rights_statement|check_receipt|original)/.test(error.message))
    ({ data, error } = await insert({ ...row, ...credit }));
  if (error && track.basedOn && /based_on/.test(error.message)) ({ data, error } = await insert(row));
  if (error || !data) {
    await db().storage.from('tracks').remove([audioPath]);
    if (coverPath) await db().storage.from('covers').remove([coverPath]);
    // The database's own reasons (paused account, check refused) are written for people.
    const own = error?.message && /[А-Яа-яЁё]/.test(error.message) ? tr(error.message) : null;
    if (error?.code === '42501') throw new SceneError(tr('Сейчас публиковать нельзя: открой «Нарушения и жалобы» в профиле.'));
    throw new SceneError(own ?? tr('Не удалось опубликовать, попробуй ещё раз'));
  }
  return { postId: data.id as string, file: e, rendered, review: checked?.verdict === 'review' };
}

export type Credit = { id: string; title: string; username: string };

/**
 * The open beat a post was recorded over (posts.based_on), or null. Its own query, so the feed keeps
 * working before the open-beats migration is applied (the column is missing there: this returns null).
 */
export async function fetchCredit(postId: string): Promise<Credit | null> {
  if (!sceneAvailable()) return null;
  const { data, error } = await db().from('posts').select('based_on').eq('id', postId).maybeSingle();
  const base = (data as { based_on?: string | null } | null)?.based_on;
  if (error || !base) return null;
  const { data: b } = await db()
    .from('posts')
    .select('id,title,author:profiles!posts_user_id_fkey(username)')
    .eq('id', base)
    .maybeSingle();
  if (!b) return null;
  const row = b as unknown as { id: string; title: string; author: { username: string } | { username: string }[] | null };
  const author = Array.isArray(row.author) ? row.author[0] : row.author;
  return { id: row.id, title: row.title, username: author?.username ?? '' };
}

export async function deletePost(post: Post) {
  requireUser();
  const { data } = await db().from('posts').select('audio_path,cover_path').eq('id', post.id).maybeSingle();
  const { error } = await db().from('posts').delete().eq('id', post.id);
  if (error) throw new SceneError(tr('Не удалось удалить'));
  if (data?.audio_path) await db().storage.from('tracks').remove([data.audio_path]);
  if (data?.cover_path) await db().storage.from('covers').remove([data.cover_path]);
}

/** «0:48», «1:12:40». */
export function clock(sec: number | null | undefined) {
  const s = Math.max(0, Math.floor(sec ?? 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Parse a pasted tracklist: one line per track, «12:30 Artist - Title» (also «1:02:10», «[12:30]»). */
export function parseTracklist(text: string): TracklistItem[] {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const m = /^\s*\[?((?:\d{1,2}:)?\d{1,2}:\d{2})\]?\s*[-–.)]?\s*(.+)$/.exec(line);
      if (!m) return null;
      const at = m[1].split(':').reduce((acc, v) => acc * 60 + Number(v), 0);
      const rest = m[2].trim();
      const [artist, ...title] = rest.split(/\s+[-–—]\s+/);
      return title.length ? { at, artist: artist.trim(), title: title.join(' - ').trim() } : { at, artist: '', title: rest };
    })
    .filter((x): x is TracklistItem => !!x && !!x.title)
    .sort((a, b) => a.at - b.at)
    .slice(0, 200);
}

export function tracklistText(items: TracklistItem[]) {
  return items.map((t) => `${clock(t.at)} ${t.artist ? `${t.artist} - ` : ''}${t.title}`).join('\n');
}
