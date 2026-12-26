// «Сцена» protection (user, 2026-12-26): rights label on every post, the check before publishing,
// owner claims, strikes, rights verification (the base for later monetisation), moderation for staff.
// Database: migration 20261226000000_scene_rights.sql. Server: POST /scene/check (backend/app/scene_check.py).
// Every call here copes with the migration not being applied yet: then it returns empty data.
import { ApiError, postFile } from './api';
import { db, me, requireUser, SceneError } from './scene';
import { tr } from '@/lib/i18n';

/** Version of the rules the author agrees to when publishing; stored with each post. */
export const RULES_VERSION = '2026-12-26';

/**
 * own: my music (also when only inspired by someone else's) · licensed: my song over a bought beat ·
 * derived: built on someone else's recording (cover, remix, verse over another artist's beat) ·
 * open_beat: over an open beat from «Сцена» · set: DJ set.
 */
export type RightsKind = 'own' | 'licensed' | 'derived' | 'open_beat' | 'set';

export type CheckResult = {
  verdict: 'passed' | 'review';
  audioPath: string;
  receipt: string;
};

/**
 * Fingerprint check + upload on the processing server. null when the server does not have the check
 * yet (older deploy, PC server): then the app uploads the file itself as before.
 */
export async function checkBeforePublish(
  file: { uri: string; name: string; mimeType: string },
  kind: RightsKind,
  basedOn?: string | null,
): Promise<CheckResult | null> {
  let res: Response;
  try {
    res = await postFile('/scene/check', file, basedOn ? { kind, based_on: basedOn } : { kind });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) throw new SceneError(e.message);
    return null; // server unreachable: the database decides whether an unchecked post may go up
  }
  if (res.status === 404 || res.status === 405 || res.status === 503) return null;
  if (!res.ok) {
    let detail = tr('Не удалось проверить трек, попробуй ещё раз');
    try {
      const body = await res.json();
      if (typeof body?.detail === 'string') detail = tr(body.detail);
    } catch {}
    throw new SceneError(detail);
  }
  const out = await res.json();
  return { verdict: out.verdict === 'review' ? 'review' : 'passed', audioPath: out.audioPath, receipt: out.receipt };
}

export type PostRights = {
  rightsKind: RightsKind;
  original: string | null;
  hidden: boolean;
  hiddenReason: 'claim' | 'reports' | 'review' | 'ban' | 'original' | null;
  checkStatus: 'unchecked' | 'passed' | 'review';
  verified: boolean;
  monetizable: boolean;
  openStems: boolean;
};

/** The rights label of a post (its own query, so the feed works before the migration). */
export async function fetchRights(postId: string): Promise<PostRights | null> {
  const { data, error } = await db()
    .from('posts')
    .select('rights_kind,original,hidden,hidden_reason,check_status,rights_verified,open_stems,monetizable')
    .eq('id', postId)
    .maybeSingle();
  if (error || !data) return null;
  const r = data as Record<string, unknown>;
  return {
    rightsKind: (r.rights_kind as RightsKind) ?? 'own',
    original: (r.original as string | null) ?? null,
    hidden: !!r.hidden,
    hiddenReason: (r.hidden_reason as PostRights['hiddenReason']) ?? null,
    checkStatus: (r.check_status as PostRights['checkStatus']) ?? 'unchecked',
    verified: !!r.rights_verified,
    monetizable: !!r.monetizable,
    openStems: !!r.open_stems,
  };
}

export const KIND_LABEL: Record<RightsKind, string> = {
  own: 'Своя музыка',
  licensed: 'Бит по лицензии',
  derived: 'На основе чужого',
  open_beat: 'На открытом бите',
  set: 'DJ-сет',
};

export const HIDDEN_REASON: Record<NonNullable<PostRights['hiddenReason']>, string> = {
  claim: 'Скрыт по заявке правообладателя, пока модератор её рассматривает. Можно ответить в «Нарушения и жалобы».',
  reports: 'Скрыт после нескольких жалоб, пока модератор их смотрит.',
  review: 'Похож на трек другого автора на Сцене. Его посмотрит человек, обычно в течение 3 дней. Пока трек видишь только ты.',
  ban: 'Скрыт: аккаунт закрыт после трёх подтверждённых нарушений.',
  original: 'Скрыт: оригинал, на котором он записан, удалён по заявке правообладателя.',
};

/** Allow or forbid others to record over the author's own track. */
export async function setOpenStems(postId: string, open: boolean) {
  requireUser();
  const { error } = await db().from('posts').update({ open_stems: open }).eq('id', postId);
  if (error) throw new SceneError(tr('Не получилось, попробуй ещё раз'));
}

// ---------------------------------------------------------------------------------------------
// Owner claims

export type Taken = 'track' | 'beat' | 'vocals' | 'other';

export const TAKEN: { id: Taken; label: string }[] = [
  { id: 'track', label: 'Трек' },
  { id: 'beat', label: 'Бит' },
  { id: 'vocals', label: 'Вокал' },
  { id: 'other', label: 'Другое' },
];

export async function sendClaim(input: {
  postId: string;
  taken: Taken;
  name: string;
  contact: string;
  originalUrl: string;
  details: string;
}) {
  const uid = requireUser();
  const { error } = await db().from('reports').insert({
    reporter_id: uid,
    post_id: input.postId,
    reason: 'copyright',
    kind: 'claim',
    taken: input.taken,
    claimant_name: input.name.trim().slice(0, 120),
    claimant_contact: input.contact.trim().slice(0, 200),
    original_url: input.originalUrl.trim().slice(0, 500) || null,
    details: input.details.trim().slice(0, 500) || null,
    sworn: true,
  });
  if (error?.code === '23505') throw new SceneError(tr('Ты уже отправлял заявку на этот трек. Мы её рассматриваем.'));
  if (error) throw new SceneError(tr('Не удалось отправить заявку, попробуй ещё раз'));
}

// ---------------------------------------------------------------------------------------------
// The author's standing and the claims about their posts

export type Standing = { strikes: number; pausedUntil: string | null; closed: boolean };

export async function myStanding(): Promise<Standing> {
  if (!me()) return { strikes: 0, pausedUntil: null, closed: false };
  const { data, error } = await db().rpc('my_standing');
  if (error || !data) return { strikes: 0, pausedUntil: null, closed: false };
  const s = data as { strikes?: number; paused_until?: string | null; closed?: boolean | null };
  const paused = s.paused_until && new Date(s.paused_until).getTime() > Date.now() ? s.paused_until : null;
  return { strikes: Number(s.strikes ?? 0), pausedUntil: paused, closed: !!s.closed };
}

export type Claim = {
  id: string;
  postId: string | null;
  postTitle: string | null;
  kind: 'claim' | 'auto';
  taken: Taken | null;
  originalUrl: string | null;
  status: 'open' | 'resolved' | 'rejected';
  createdAt: string;
  reviewDue: string | null;
  appeal: string | null;
  note: string | null;
};

export async function myClaims(): Promise<Claim[]> {
  if (!me()) return [];
  const { data, error } = await db().rpc('my_claims');
  if (error || !Array.isArray(data)) return [];
  return data.map((r: Record<string, unknown>) => ({
    id: r.id as string,
    postId: (r.post_id as string) ?? null,
    postTitle: (r.post_title as string) ?? null,
    kind: r.kind === 'auto' ? 'auto' : 'claim',
    taken: (r.taken as Taken) ?? null,
    originalUrl: (r.original_url as string) ?? null,
    status: r.status as Claim['status'],
    createdAt: r.created_at as string,
    reviewDue: (r.review_due as string) ?? null,
    appeal: (r.appeal as string) ?? null,
    note: (r.resolution_note as string) ?? null,
  }));
}

/** Counter-statement: why the track is the author's or used with permission. */
export async function appealClaim(id: string, text: string) {
  requireUser();
  const { error } = await db().rpc('appeal_claim', { p_report: id, p_text: text });
  if (error) throw new SceneError(error.message.match(/[А-Яа-яЁё]/) ? tr(error.message) : tr('Не получилось, попробуй ещё раз'));
}

/** Ask staff to confirm the rights (proof: stems, project file, beat licence, distributor report). */
export async function requestRightsReview(postId: string, proof: string) {
  const uid = requireUser();
  const { error } = await db().from('rights_requests').insert({ post_id: postId, user_id: uid, proof: proof.trim().slice(0, 1000) });
  if (error?.code === '23505') throw new SceneError(tr('Заявка уже отправлена, мы её смотрим.'));
  if (error) throw new SceneError(tr('Не удалось отправить, попробуй ещё раз'));
}

/** A publishing pause or a closed account, as a sentence for the publish screen; null when all is well. */
export function standingBlock(s: Standing): string | null {
  if (s.closed) return tr('Аккаунт закрыт после трёх подтверждённых нарушений: публиковать нельзя. Твои треки в Медиатеке остаются.');
  if (s.pausedUntil)
    return tr('Публикации на паузе до {date} после двух подтверждённых нарушений.', {
      date: new Date(s.pausedUntil).toLocaleDateString(),
    });
  return null;
}

// ---------------------------------------------------------------------------------------------
// Staff

/** Team account (profiles.is_staff): Profile shows «Модерация». */
export async function amIStaff(): Promise<boolean> {
  if (!me()) return false;
  const { data, error } = await db().rpc('is_staff');
  return !error && data === true;
}

export type QueueItem = {
  id: string;
  kind: 'report' | 'claim' | 'auto';
  reason: string;
  taken: Taken | null;
  details: string | null;
  claimantName: string | null;
  claimantContact: string | null;
  originalUrl: string | null;
  createdAt: string;
  reviewDue: string | null;
  appeal: string | null;
  postId: string | null;
  postTitle: string | null;
  authorUsername: string | null;
  authorStrikes: number;
};

export async function staffQueue(): Promise<QueueItem[]> {
  const { data, error } = await db().rpc('staff_reports');
  if (error) throw new SceneError(tr('Модерация доступна только команде'));
  return (data ?? []).map((r: Record<string, unknown>) => ({
    id: r.id as string,
    kind: r.kind as QueueItem['kind'],
    reason: r.reason as string,
    taken: (r.taken as Taken) ?? null,
    details: (r.details as string) ?? null,
    claimantName: (r.claimant_name as string) ?? null,
    claimantContact: (r.claimant_contact as string) ?? null,
    originalUrl: (r.original_url as string) ?? null,
    createdAt: r.created_at as string,
    reviewDue: (r.review_due as string) ?? null,
    appeal: (r.appeal as string) ?? null,
    postId: (r.post_id as string) ?? null,
    postTitle: (r.post_title as string) ?? null,
    authorUsername: (r.author_username as string) ?? null,
    authorStrikes: Number(r.author_strikes ?? 0),
  }));
}

export async function resolveReport(id: string, upheld: boolean, note?: string) {
  const { error } = await db().rpc('resolve_report', { p_report: id, p_upheld: upheld, p_note: note ?? null });
  if (error) throw new SceneError(tr('Не получилось, попробуй ещё раз'));
}

export type RightsRequest = {
  id: string;
  postId: string;
  postTitle: string;
  rightsKind: RightsKind;
  original: string | null;
  username: string;
  proof: string;
  createdAt: string;
};

export async function staffRightsRequests(): Promise<RightsRequest[]> {
  const { data, error } = await db().rpc('staff_rights_requests');
  if (error) return [];
  return (data ?? []).map((r: Record<string, unknown>) => ({
    id: r.id as string,
    postId: r.post_id as string,
    postTitle: r.post_title as string,
    rightsKind: r.rights_kind as RightsKind,
    original: (r.original as string) ?? null,
    username: r.username as string,
    proof: r.proof as string,
    createdAt: r.created_at as string,
  }));
}

export async function resolveRightsRequest(id: string, ok: boolean, note?: string) {
  const { error } = await db().rpc('resolve_rights_request', { p_request: id, p_ok: ok, p_note: note ?? null });
  if (error) throw new SceneError(tr('Не получилось, попробуй ещё раз'));
}
