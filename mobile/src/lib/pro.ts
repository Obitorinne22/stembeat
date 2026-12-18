// Free vs Pro («Pro = без лимитов», user's pick 2026-11-28; Free limit per day since 2026-12-18).
// Free: 3 new tracks a day (the server counts it too), MP3, DJ set
// recordings up to 10 minutes, TikTok/Reels videos with the HELLA SOUND mark. Split quality is the same
// for everyone (decided 2026-12-18: «Максимум» is the default, not a Pro perk).
// Pro: no daily limit, WAV, sets of any length, videos without the mark.
// The limits live here in one place so they are easy to change. Purchases go through
// lib/purchases (RevenueCat once the App Store products exist).
import { router } from 'expo-router';

import { useStore } from './store';

export const FREE_PER_DAY = 3;
/** A DJ set recording in Free stops by itself after this many seconds. */
export const FREE_SET_SECONDS = 10 * 60;
const DAY = 24 * 3600 * 1000;

export type ProReason = 'limit' | 'wav' | 'profile' | 'header' | 'set';

export const isPro = () => useStore.getState().plan === 'pro';

/** Uploads in the last 24 hours. */
export function uploadsToday(now = Date.now()) {
  return (useStore.getState().uploads ?? []).filter((t) => now - t < DAY);
}

export function uploadsLeft(now = Date.now()) {
  return isPro() ? Infinity : Math.max(0, FREE_PER_DAY - uploadsToday(now).length);
}

/** When the next free upload frees up (the oldest one in the window turns 24 hours old). */
export function nextFreeAt(now = Date.now()): number | null {
  const list = uploadsToday(now).sort((a, b) => a - b);
  return list.length >= FREE_PER_DAY ? list[0] + DAY : null;
}

export function logUpload(now = Date.now()) {
  const s = useStore.getState();
  useStore.setState({ uploads: [...(s.uploads ?? []).filter((t) => now - t < DAY), now] });
}

/** True when the user may go on; otherwise opens the Pro screen and returns false. */
export function requirePro(reason: ProReason): boolean {
  if (isPro()) return true;
  router.push({ pathname: '/pro', params: { reason } });
  return false;
}

/** `manual`: Pro given outside the App Store (staff, the test switch); left out keeps what it was. */
export function setPlan(plan: 'free' | 'pro', manual?: boolean) {
  useStore.setState(manual === undefined ? { plan } : { plan, planManual: manual });
}

/**
 * «Хочу Pro» while Pro is not on sale: tells the server (demand signal per source) and remembers it
 * so the button can say «Записали». Never throws: a failed send is simply tried again next time.
 */
export async function wantPro(source: ProReason | 'pro'): Promise<void> {
  const s = useStore.getState();
  useStore.setState({ proInterest: Array.from(new Set([...(s.proInterest ?? []), source])) });
  try {
    const { apiFetch } = await import('./api');
    await apiFetch('/interest/pro', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source }),
    });
  } catch {
    // Offline or no session: the tap is still remembered on the phone.
  }
}
