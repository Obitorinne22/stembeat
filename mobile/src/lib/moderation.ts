// Reports, blocks and account deletion: required by App Store (guidelines 1.2 and 5.1.1(v)) and
// Google Play. Tables reports and blocks, RPC delete_my_account (migration 20261125000000).
import { Alert } from 'react-native';

import { signOut } from './auth';
import { blockedIds, db, forgetBlocks, requireUser, SceneError } from './scene';
import { tr } from '@/lib/i18n';

export type ReportReason = 'copyright' | 'offensive' | 'spam' | 'impersonation' | 'other';

export const REASONS: { id: ReportReason; label: string }[] = [
  { id: 'copyright', get label() { return tr('Чужая музыка, нарушены права'); } },
  { id: 'offensive', get label() { return tr('Оскорбления или неприемлемое'); } },
  { id: 'spam', get label() { return tr('Спам'); } },
  { id: 'impersonation', get label() { return tr('Выдаёт себя за другого'); } },
  { id: 'other', get label() { return tr('Другое'); } },
];

export async function report(target: { postId?: string; profileId?: string }, reason: ReportReason) {
  const uid = requireUser();
  const { error } = await db()
    .from('reports')
    .insert({ reporter_id: uid, post_id: target.postId ?? null, profile_id: target.profileId ?? null, reason });
  // A repeated report of the same post is fine: it is already with us.
  if (error && error.code !== '23505') throw new SceneError(tr('Не удалось отправить жалобу, попробуй ещё раз'));
}

export async function setBlocked(authorId: string, block: boolean) {
  const uid = requireUser();
  const res = block
    ? await db().from('blocks').upsert({ blocker_id: uid, blocked_id: authorId }, { ignoreDuplicates: true })
    : await db().from('blocks').delete().eq('blocker_id', uid).eq('blocked_id', authorId);
  if (res.error) throw new SceneError(tr('Не получилось, попробуй ещё раз'));
  const set = await blockedIds();
  if (block) set.add(authorId);
  else set.delete(authorId);
}

export function askBlock(author: { id: string; username: string }, onDone?: () => void) {
  Alert.alert(
    tr('Заблокировать @{username}?', { username: author.username }),
    tr('Ты больше не увидишь его треки и профиль в ленте и поиске, подписки друг на друга отменятся.'),
    [
      { text: tr('Отмена'), style: 'cancel' },
      {
        text: tr('Заблокировать'),
        style: 'destructive',
        onPress: () =>
          void setBlocked(author.id, true)
            .then(() => onDone?.())
            .catch((e) => Alert.alert(tr('Не получилось'), (e as Error).message)),
      },
    ],
  );
}

/** Remove every file under <uid>/ in a bucket (one level of subfolders, e.g. covers/<uid>/collections). */
async function removeFolder(bucket: string, folder: string, depth = 0) {
  const store = db().storage.from(bucket);
  const { data } = await store.list(folder, { limit: 1000 });
  if (!data?.length) return;
  const files = data.filter((f) => f.id).map((f) => `${folder}/${f.name}`);
  if (files.length) await store.remove(files);
  if (depth < 1) {
    for (const sub of data.filter((f) => !f.id)) await removeFolder(bucket, `${folder}/${sub.name}`, depth + 1);
  }
}

/** Delete the account and everything published from it. Local tracks on the phone stay. */
export async function deleteAccount() {
  const uid = requireUser();
  for (const bucket of ['tracks', 'covers', 'avatars']) {
    try {
      await removeFolder(bucket, uid);
    } catch {
      // Files left behind are removed by hand on request; the account itself must still go.
    }
  }
  const { error } = await db().rpc('delete_my_account');
  if (error) throw new SceneError(tr('Не удалось удалить аккаунт. Напиши нам, и мы удалим его вручную'));
  forgetBlocks();
  await signOut();
}
