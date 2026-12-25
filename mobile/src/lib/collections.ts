// «Сцена»: albums and playlists (tables collections, collection_items). An album holds only its
// author's own posts (the database checks it); a playlist can hold anyone's. The cover is the one the
// owner picked, else the first item's cover. Private ones are seen only by their owner.
import { localBytes } from './bytes';
import { db, me, POST_COLS, requireUser, SceneError, toPosts, type Author, type Post, type Row } from './scene';
import { tr } from '@/lib/i18n';

export type CollectionKind = 'album' | 'playlist';

export type Collection = {
  id: string;
  kind: CollectionKind;
  title: string;
  description: string | null;
  itemCount: number;
  updatedAt: string;
  isPublic: boolean;
  author: Author;
  coverUrl: string | null;
  /** True when the owner picked a cover (not the first track's). */
  ownCover: boolean;
};

const COLS =
  'id,kind,title,description,item_count,updated_at,is_public,cover_path,author:profiles!collections_user_id_fkey(id,username,first_name,avatar_url)';

type CRow = {
  id: string;
  kind: CollectionKind;
  title: string;
  description: string | null;
  item_count: number;
  updated_at: string;
  is_public: boolean;
  cover_path: string | null;
  author: { id: string; username: string; first_name: string; avatar_url: string | null } | null;
};

/** First cover of each collection, in one query. */
async function covers(ids: string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  if (!ids.length) return out;
  const { data } = await db()
    .from('collection_items')
    .select('collection_id,position,post:posts(cover_path)')
    .in('collection_id', ids)
    .order('position', { ascending: true });
  for (const r of (data ?? []) as unknown as { collection_id: string; post: { cover_path: string | null } | null }[]) {
    if (out.get(r.collection_id)) continue;
    const path = r.post?.cover_path;
    out.set(r.collection_id, path ? db().storage.from('covers').getPublicUrl(path).data.publicUrl : null);
  }
  return out;
}

const coverUrl = (path: string) => db().storage.from('covers').getPublicUrl(path).data.publicUrl;

async function toCollections(rows: CRow[]): Promise<Collection[]> {
  const cv = await covers(rows.filter((r) => !r.cover_path).map((r) => r.id));
  return rows
    .filter((r) => r.author)
    .map((r) => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      description: r.description,
      itemCount: r.item_count,
      updatedAt: r.updated_at,
      isPublic: r.is_public,
      author: {
        id: r.author!.id,
        username: r.author!.username,
        firstName: r.author!.first_name,
        avatarUrl: r.author!.avatar_url,
      },
      coverUrl: r.cover_path ? coverUrl(r.cover_path) : (cv.get(r.id) ?? null),
      ownCover: !!r.cover_path,
    }));
}

export async function fetchCollection(id: string): Promise<{ collection: Collection; posts: Post[]; isMine: boolean } | null> {
  const { data, error } = await db().from('collections').select(COLS).eq('id', id).maybeSingle();
  if (error) throw new SceneError(tr('Не удалось загрузить'));
  if (!data) return null;
  const [collection] = await toCollections([data as unknown as CRow]);
  if (!collection) return null;
  const { data: items } = await db()
    .from('collection_items')
    .select(`position,post:posts(${POST_COLS})`)
    .eq('collection_id', id)
    .order('position', { ascending: true });
  const rows = ((items ?? []) as unknown as { post: Row | null }[]).map((i) => i.post).filter((p): p is Row => !!p);
  return { collection, posts: await toPosts(rows), isMine: me() === collection.author.id };
}

export async function fetchUserCollections(userId: string): Promise<Collection[]> {
  const { data, error } = await db()
    .from('collections')
    .select(COLS)
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
    .limit(50);
  if (error) throw new SceneError(tr('Не удалось загрузить альбомы'));
  return toCollections((data ?? []) as unknown as CRow[]);
}

/** My albums and playlists, with whether each already holds the post. */
export async function fetchMyCollectionsFor(postId: string): Promise<{ collection: Collection; has: boolean }[]> {
  const uid = requireUser();
  const list = await fetchUserCollections(uid);
  if (!list.length) return [];
  const { data } = await db()
    .from('collection_items')
    .select('collection_id')
    .eq('post_id', postId)
    .in(
      'collection_id',
      list.map((c) => c.id),
    );
  const has = new Set(((data ?? []) as { collection_id: string }[]).map((r) => r.collection_id));
  return list.map((c) => ({ collection: c, has: has.has(c.id) }));
}

export async function searchCollections(q: string): Promise<Collection[]> {
  const text = q.trim();
  if (text.length < 2) return [];
  const { data, error } = await db()
    .from('collections')
    .select(COLS)
    .ilike('title', `%${text.replace(/[%_\\]/g, (c) => `\\${c}`)}%`)
    .eq('is_public', true)
    .gt('item_count', 0)
    .order('updated_at', { ascending: false })
    .limit(20);
  if (error) throw new SceneError(tr('Поиск не сработал, попробуй ещё раз'));
  return toCollections((data ?? []) as unknown as CRow[]);
}

export type CollectionInput = {
  kind: CollectionKind;
  title: string;
  description: string;
  isPublic: boolean;
  /** Local image picked for the cover; null removes the picked cover; undefined keeps it. */
  cover?: string | null;
};

const clean = (i: CollectionInput) => ({
  title: i.title.trim().slice(0, 80),
  description: i.description.trim() ? i.description.trim().slice(0, 300) : null,
  is_public: i.isPublic,
});

async function uploadCover(uid: string, id: string, local: string): Promise<string | null> {
  const path = `${uid}/collections/${id}-${Date.now().toString(36)}.jpg`;
  const res = await db().storage.from('covers').upload(path, await localBytes(local), { contentType: 'image/jpeg' });
  return res.error ? null : path;
}

export async function createCollection(input: CollectionInput | CollectionKind, title?: string): Promise<string> {
  const i: CollectionInput =
    typeof input === 'string' ? { kind: input, title: title ?? '', description: '', isPublic: true } : input;
  const uid = requireUser();
  const { data, error } = await db()
    .from('collections')
    .insert({ user_id: uid, kind: i.kind, ...clean(i) })
    .select('id')
    .single();
  if (error || !data) throw new SceneError(tr('Не удалось создать, попробуй ещё раз'));
  const id = data.id as string;
  if (i.cover) {
    const path = await uploadCover(uid, id, i.cover);
    if (path) await db().from('collections').update({ cover_path: path }).eq('id', id);
  }
  return id;
}

export async function updateCollection(id: string, i: CollectionInput) {
  const uid = requireUser();
  const patch: Record<string, unknown> = clean(i);
  let old: string | null = null;
  if (i.cover !== undefined) {
    const { data } = await db().from('collections').select('cover_path').eq('id', id).maybeSingle();
    old = (data?.cover_path as string | null) ?? null;
    patch.cover_path = i.cover ? await uploadCover(uid, id, i.cover) : null;
  }
  const { error } = await db().from('collections').update(patch).eq('id', id);
  if (error) throw new SceneError(tr('Не удалось сохранить'));
  if (old && old !== patch.cover_path) await db().storage.from('covers').remove([old]);
}

export async function reorderCollection(id: string, postIds: string[]) {
  requireUser();
  const { error } = await db().rpc('reorder_collection', { p_collection: id, p_posts: postIds });
  if (error) throw new SceneError(tr('Не удалось сохранить порядок'));
}

/** Tracks to add: my own releases, ones I liked, or a Сцена search. */
export async function fetchMyPosts(): Promise<Post[]> {
  const uid = requireUser();
  const { data, error } = await db()
    .from('posts')
    .select(POST_COLS)
    .eq('user_id', uid)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw new SceneError(tr('Не удалось загрузить твои треки'));
  return toPosts((data ?? []) as unknown as Row[]);
}

export async function fetchLikedPosts(): Promise<Post[]> {
  const uid = requireUser();
  const { data, error } = await db()
    .from('likes')
    .select(`created_at,post:posts(${POST_COLS})`)
    .eq('user_id', uid)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw new SceneError(tr('Не удалось загрузить понравившиеся'));
  const rows = ((data ?? []) as unknown as { post: Row | null }[]).map((r) => r.post).filter((p): p is Row => !!p);
  return toPosts(rows);
}

/** Which of these posts the collection already holds. */
export async function fetchCollectionPostIds(id: string): Promise<Set<string>> {
  const { data } = await db().from('collection_items').select('post_id').eq('collection_id', id);
  return new Set(((data ?? []) as { post_id: string }[]).map((r) => r.post_id));
}

export async function deleteCollection(id: string) {
  requireUser();
  const { data } = await db().from('collections').select('cover_path').eq('id', id).maybeSingle();
  const { error } = await db().from('collections').delete().eq('id', id);
  if (error) throw new SceneError(tr('Не удалось удалить'));
  if (data?.cover_path) await db().storage.from('covers').remove([data.cover_path as string]);
}

export async function setInCollection(collectionId: string, postId: string, on: boolean) {
  requireUser();
  const res = on
    ? await db().from('collection_items').upsert({ collection_id: collectionId, post_id: postId }, { ignoreDuplicates: true })
    : await db().from('collection_items').delete().eq('collection_id', collectionId).eq('post_id', postId);
  if (res.error) {
    throw new SceneError(
      res.error.code === '42501' ? tr('В альбом можно добавить только свои треки') : tr('Не получилось, попробуй ещё раз'),
    );
  }
}

export const kindLabel = (k: CollectionKind) => (k === 'album' ? tr('Альбом') : tr('Плейлист'));
