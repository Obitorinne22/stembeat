// DJ set recording on iOS: ReplayKit captures what the app plays (and the screen for the video),
// AVAssetWriter writes it to files. Null in Expo Go and on web: the DJ screen then logs the tracklist only.
import { requireOptionalNativeModule } from 'expo';

export type SetRecording = {
  /** file:// URI of the sound (M4A), null when no sound came through. */
  audio: string | null;
  /** file:// URI of the screen video with sound (MP4), null when the video was off or failed. */
  video: string | null;
  /** Seconds of sound written. */
  duration: number;
};

type Native = {
  isAvailable(): boolean;
  isRecording(): boolean;
  start(withVideo: boolean): Promise<void>;
  stop(): Promise<SetRecording>;
};

export const SetRecorder = requireOptionalNativeModule<Native>('SetRecorder');
