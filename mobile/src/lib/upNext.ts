// «Добавить в очередь» and «Таймер сна» for the player (user, 2026-12-25, like Spotify). The
// queue holds tracks the user lined up by hand; they play before the rest of Медиатека goes on.
// The sleep timer pauses after some minutes or when the current track ends. Kept in memory only:
// after a restart nobody expects a timer to still be running.
import { create } from 'zustand';

export type Sleep = { kind: 'minutes'; at: number; minutes: number } | { kind: 'end' } | null;

type UpNext = {
  items: string[];
  sleep: Sleep;
};

export const useUpNext = create<UpNext>(() => ({ items: [], sleep: null }));

/** Put a track after the ones already lined up. */
export function addToQueue(id: string) {
  useUpNext.setState((s) => ({ items: [...s.items, id] }));
}

export function removeFromQueue(index: number) {
  useUpNext.setState((s) => ({ items: s.items.filter((_, i) => i !== index) }));
}

export function clearQueue() {
  useUpNext.setState({ items: [] });
}

/** The next lined-up track that still exists (deleted or unplayable ones are skipped). */
export function takeUpNext(valid: (id: string) => boolean): string | null {
  const items = useUpNext.getState().items;
  const i = items.findIndex(valid);
  if (i < 0) {
    if (items.length) clearQueue();
    return null;
  }
  useUpNext.setState({ items: items.slice(i + 1) });
  return items[i];
}

export const SLEEP_MINUTES = [5, 15, 30, 45, 60] as const;
