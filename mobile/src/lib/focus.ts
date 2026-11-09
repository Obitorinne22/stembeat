// Which player owns the speaker: the studio (your tracks and stems) or the Сцена player (published
// tracks). Starting one stops the other; the mini-player shows the owner.
import { create } from 'zustand';

type Owner = 'studio' | 'scene';

export const useAudioFocus = create<{ owner: Owner }>(() => ({ owner: 'studio' }));

const stops: Partial<Record<Owner, () => void>> = {};

export function registerStop(owner: Owner, stop: () => void) {
  stops[owner] = stop;
}

export function claimAudio(owner: Owner) {
  const prev = useAudioFocus.getState().owner;
  if (prev !== owner) stops[prev]?.();
  useAudioFocus.setState({ owner });
}
