// Студия on iOS: the audio session for recording a voice like the iPhone's Voice Memos (phone or
// wired microphone, Bluetooth headphones as hi-fi output only, no voice processing). See
// ios/VoiceSessionModule.swift. Null in Expo Go, on Android and on the web.
import { requireOptionalNativeModule } from 'expo';

export type VoiceRoute = {
  input: string;
  inputType: string;
  output: string;
  outputType: string;
  /** The beat plays from the phone itself: the microphone will hear it. */
  onSpeaker: boolean;
  sampleRate: number;
  inputLatency: number;
  outputLatency: number;
  mode: string;
};

type Native = {
  configureForRecording(): Promise<VoiceRoute>;
  route(): VoiceRoute;
};

export const VoiceSession = requireOptionalNativeModule<Native>('VoiceSession');
