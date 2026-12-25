import { tr } from '@/lib/i18n';
// What the progress poll does when asking the server fails. Pure, so it is unit tested
// (tests/pollPolicy.test.mjs) without React Native.

/** Network blips are retried; after this long without a single answer the track fails with the reason. */
export const OFFLINE_GIVE_UP_MS = 10 * 60 * 1000;

/** Plain words for a server that does not answer while a track uploads or splits. */
export const NO_SERVER_ERROR = 'Сервер разделения недоступен. Проверь интернет и нажми «Попробовать снова».';

export type PollVerdict = { stop: false } | { stop: true; error: string };

/**
 * `status`: the HTTP status the server answered with, or null when it did not answer at all.
 * `offlineSinceMs`: when the server last stopped answering (null while it answers).
 */
export function pollVerdict(status: number | null, offlineSinceMs: number | null, nowMs: number): PollVerdict {
  if (status === 404) {
    return { stop: true, error: tr('Сервер больше не помнит этот трек (его могли перезапустить). Нажми «Попробовать снова».') };
  }
  if (status === 401 || status === 403) {
    return { stop: true, error: tr('Вход истёк. Открой профиль, войди снова и нажми «Попробовать снова».') };
  }
  if (status === null && offlineSinceMs !== null && nowMs - offlineSinceMs > OFFLINE_GIVE_UP_MS) {
    return { stop: true, error: NO_SERVER_ERROR };
  }
  return { stop: false };
}
