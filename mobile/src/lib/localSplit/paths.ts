// Where stems split in the phone live. Kept apart from the splitting code so the player can ask
// for a path without loading the runtime.
import { Directory, File, Paths } from 'expo-file-system';

import type { Track } from '../store';
import type { StemId } from '@/theme';

export const dirOf = (trackId: string) => new Directory(Paths.document, 'local-stems', trackId);

/** Where a stem split in the phone lives, or null when the track has none. */
export function localStemUri(t: Pick<Track, 'id' | 'localStems'>, stem: StemId): string | null {
  if (!t.localStems) return null;
  return new File(dirOf(t.id), `${stem}.wav`).uri;
}

export function deleteLocalStems(trackId: string) {
  try {
    const d = dirOf(trackId);
    if (d.exists) d.delete();
  } catch {
    // already gone
  }
}
