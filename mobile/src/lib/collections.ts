// «Сцена»: albums and playlists (tables collections, collection_items). An album holds only its
// author's own posts (the database checks it); a playlist can hold anyone's. The cover is the first
// item's cover, so there is nothing extra to upload.
import { db, me, POST_COLS, requireUser, SceneError, toPosts, type Author, type Post, type Row } from './scene';

export type CollectionKind = 'album' | 'playlist';

export type Collection = {
  id: string;
  kind: CollectionKind;
  title: string;
  description: string | null;
  itemCount: number;
  updatedAt: string;
  author: Author;
  coverUrl: string | null;
};

const COLS =
  'id,kind,title,description,item_count,updated_at,author:profiles!collections_user_id_fkey(id,username,first_name,avatar_url)';

type CRow = {
  id: string;
  kind: CollectionKind;
  title: string;
  description: string | null;
  item_count: number;
  updated_at: string;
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

async function toCollections(rows: CRow[]): Promise<Collection[]> {
  const cv = await covers(rows.map((r) => r.id));
  return rows
    .filter((r) => r.author)
    .map((r) => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      description: r.description,
      itemCount: r.item_count,
      updatedAt: r.updated_at,
      author: {
        id: r.author!.id,
        username: r.author!.username,
        firstName: r.author!.first_name,
        avatarUrl: r.author!.avatar_url,
      },
      coverUrl: cv.get(r.id) ?? null,
    }));
}

export async function fetchCollection(id: string): Promise<{ collection: Collection; posts: Post[]; isMine: boolean } | null> {
  const { data, error } = await db().from('collections').select(COLS).eq('id', id).maybeSingle();
  if (error) throw new SceneError('Не удалось загрузить');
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
  if (error) throw new SceneError('Не удалось загрузить альбомы');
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
    .gt('item_count', 0)
    .order('updated_at', { ascending: false })
    .limit(20);
  if (error) throw new SceneError('Поиск не сработал, попробуй ещё раз');
  return toCollections((data ?? []) as unknown as CRow[]);
}

export async function createCollection(kind: CollectionKind, title: string, description = ''): Promise<string> {
  const uid = requireUser();
  const { data, error } = await db()
    .from('collections')
    .insert({
      user_id: uid,
      kind,
      title: title.trim().slice(0, 80),
      description: description.trim() ? description.trim().slice(0, 300) : null,
    })
    .select('id')
    .single();
  if (error || !data) throw new SceneError('Не удалось создать, попробуй ещё раз');
  return data.id as string;
}

export async function renameCollection(id: string, title: string, description: string) {
  requireUser();
  const { error } = await db()
    .from('collections')
    .update({ title: title.trim().slice(0, 80), description: description.trim() ? description.trim().slice(0, 300) : null })
    .eq('id', id);
  if (error) throw new SceneError('Не удалось сохранить');
}

export async function deleteCollection(id: string) {
  requireUser();
  const { error } = await db().from('collections').delete().eq('id', id);
  if (error) throw new SceneError('Не удалось удалить');
}

export async function setInCollection(collectionId: string, postId: string, on: boolean) {
  requireUser();
  const res = on
    ? await db().from('collection_items').upsert({ collection_id: collectionId, post_id: postId }, { ignoreDuplicates: true })
    : await db().from('collection_items').delete().eq('collection_id', collectionId).eq('post_id', postId);
  if (res.error) {
    throw new SceneError(
      res.error.code === '42501' ? 'В альбом можно добавить только свои треки' : 'Не получилось, попробуй ещё раз',
    );
  }
}

export const kindLabel = (k: CollectionKind) => (k === 'album' ? 'Альбом' : 'Плейлист');
