import { useStore } from './store';

/** What picks a post's colour: my own published track keeps the colour it has in my library. */
export function postSeed(postId: string) {
  return useStore.getState().tracks.find((t) => t.exports?.some((e) => e.postId === postId))?.id ?? postId;
}
