// Free vs Pro. Free: 3 new tracks a week and MP3 export; Pro: no weekly limit, WAV, priority.
// The limits live here in one place so they are easy to change. Purchases go through
// lib/purchases (RevenueCat once the App Store products exist).
import { router } from 'expo-router';

import { useStore } from './store';

export const FREE_PER_WEEK = 3;
const WEEK = 7 * 24 * 3600 * 1000;

export type ProReason = 'limit' | 'wav' | 'profile' | 'header';

export const isPro = () => useStore.getState().plan === 'pro';

/** Uploads in the last 7 days. */
export function uploadsThisWeek(now = Date.now()) {
  return (useStore.getState().uploads ?? []).filter((t) => now - t < WEEK);
}

export function uploadsLeft(now = Date.now()) {
  return isPro() ? Infinity : Math.max(0, FREE_PER_WEEK - uploadsThisWeek(now).length);
}

/** When the next free upload frees up (the oldest one in the window turns 7 days old). */
export function nextFreeAt(now = Date.now()): number | null {
  const list = uploadsThisWeek(now).sort((a, b) => a - b);
  return list.length >= FREE_PER_WEEK ? list[0] + WEEK : null;
}

export function logUpload(now = Date.now()) {
  const s = useStore.getState();
  useStore.setState({ uploads: [...(s.uploads ?? []).filter((t) => now - t < WEEK), now] });
}

/** True when the user may go on; otherwise opens the Pro screen and returns false. */
export function requirePro(reason: ProReason): boolean {
  if (isPro()) return true;
  router.push({ pathname: '/pro', params: { reason } });
  return false;
}

export function setPlan(plan: 'free' | 'pro') {
  useStore.setState({ plan });
}
