// Повтор и Вразброс (user asked, 2026-12-24): one setting for both players, the studio's own
// tracks and Сцена, kept between launches like in Spotify / Apple Music.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { tr } from '@/lib/i18n';

/** off: stop after the last track; all: start the list again; one: play the same track again. */
export type Repeat = 'off' | 'all' | 'one';

type PlayMode = {
  repeat: Repeat;
  shuffle: boolean;
  cycleRepeat: () => void;
  toggleShuffle: () => void;
};

export const usePlayMode = create<PlayMode>()(
  persist(
    (set, get) => ({
      repeat: 'off',
      shuffle: false,
      cycleRepeat: () => {
        const order: Repeat[] = ['off', 'all', 'one'];
        set({ repeat: order[(order.indexOf(get().repeat) + 1) % order.length] });
      },
      toggleShuffle: () => set({ shuffle: !get().shuffle }),
    }),
    {
      name: 'hella-play-mode-v1',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => ({ repeat: s.repeat, shuffle: s.shuffle }),
    },
  ),
);

export const REPEAT_LABEL: Record<Repeat, string> = {
  get off() { return tr('Повтор выключен'); },
  get all() { return tr('Повторять все'); },
  get one() { return tr('Повторять трек'); },
};

/**
 * A queue walker shared by both players: which id plays after `current` in `ids`.
 * `auto`: the track ended by itself (Повтор трека plays it again; with Повтор off the list stops
 * at its end). A swipe or the Next button (`auto` false) always moves on, wrapping around.
 * Вразброс picks a random track that has not played yet in this round, and remembers the order so
 * «назад» returns to the track that really played before.
 */
export function createQueue() {
  let history: string[] = [];
  let played = new Set<string>();

  return {
    /** The player switched to `id` by any means: remember it for «назад». */
    visit(id: string) {
      if (history[history.length - 1] !== id) history.push(id);
      if (history.length > 200) history = history.slice(-200);
      played.add(id);
    },
    next(ids: string[], current: string | null, auto: boolean): string | null {
      if (!ids.length) return null;
      const { repeat, shuffle } = usePlayMode.getState();
      if (auto && repeat === 'one' && current && ids.includes(current)) return current;
      if (shuffle) {
        let left = ids.filter((x) => x !== current && !played.has(x));
        if (!left.length) {
          // Everything played once: a new round, unless Повтор is off and this was the end.
          if (auto && repeat === 'off') {
            played = new Set();
            return null;
          }
          played = new Set(current ? [current] : []);
          left = ids.filter((x) => x !== current);
        }
        if (!left.length) return auto && repeat === 'off' ? null : current;
        return left[Math.floor(Math.random() * left.length)];
      }
      const i = current ? ids.indexOf(current) : -1;
      if (i + 1 < ids.length) return ids[i + 1];
      return auto && repeat === 'off' ? null : ids[0];
    },
    prev(ids: string[], current: string | null): string | null {
      if (!ids.length) return null;
      if (usePlayMode.getState().shuffle) {
        // Step back through what really played.
        while (history.length && history[history.length - 1] === current) history.pop();
        const back = history.pop();
        if (back && ids.includes(back)) return back;
      }
      const i = current ? ids.indexOf(current) : 0;
      return ids[(i - 1 + ids.length) % ids.length];
    },
  };
}

/** «Назад» within the first seconds goes to the previous track; later it restarts this one. */
export const RESTART_AFTER = 3;
