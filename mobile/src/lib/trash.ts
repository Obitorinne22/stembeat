// Deleting a track from the device: stop its processing and playback, drop its files and the entry.
import { deleteTrackFiles } from './files';
import { cancelLocalSplit } from './localSplit';
import { deleteLocalStems } from './localSplit/paths';
import { stopTracking } from './jobs';
import { closePlayer, usePlayer } from './player';
import { useStore, type Track } from './store';

export function deleteTrack(t: Track) {
  stopTracking(t.id);
  if (usePlayer.getState().trackId === t.id) closePlayer();
  deleteTrackFiles(t);
  cancelLocalSplit(t.id);
  deleteLocalStems(t.id);
  useStore.getState().removeTrack(t.id);
}
