// Features that are built but hidden for the beta (user, 2026-12-23: «прячь DJ-сеты, но укажи, что скоро
// появится»). The code stays; a build with EXPO_PUBLIC_DJ=1 turns it back on.

/** DJ console, DJ-set recording, «На деку» and publishing DJ sets. Off: the app shows «Скоро». */
export const DJ_ENABLED = process.env.EXPO_PUBLIC_DJ === '1';

/**
 * While DJ is hidden, DJ-set posts already on «Сцена» stay in the database (nothing is deleted) but are
 * left out of the feed, search and artist pages. A direct link to one still opens it.
 */
export const shownPost = (p: { kind: string }) => DJ_ENABLED || p.kind !== 'set';
