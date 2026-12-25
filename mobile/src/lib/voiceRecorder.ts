// Студия, native engine: the microphone through react-native-audio-api's recorder. Compared with the
// expo-audio recorder it knows its input latency and starts on the same clock as the beat, so a take
// lands on the beat by itself (the «Сдвиг» slider is left for Bluetooth headphones).
// Expo Go has no engine: the studio screen keeps using expo-audio's recorder there.
import { VoiceSession, type VoiceRoute } from '../../modules/voice-session';

import { logError } from './crashlog';
import { nativeAudio } from './engine';

/** How the last take was recorded (for «Проверка»). */
export let lastRecording: { route: VoiceRoute | null; onSpeaker: boolean; echoCancel: boolean; at: number } | null = null;

type Recorder = InstanceType<NonNullable<ReturnType<typeof nativeAudio>>['AudioRecorder']>;

export class VoiceRecorder {
  private rec: Recorder;
  private peak = 0;
  /** Loudness 0..1 (like expo-audio metering mapped from -60..0 dB), for the meter and the take wave. */
  level = 0;

  /**
   * A recorder for the current route, set up like the iPhone's Voice Memos: the raw microphone at
   * 48 kHz, no voice processing. On iOS the session is set first (modules/voice-session): the
   * phone's or a wired microphone, Bluetooth headphones only as hi-fi output. Before this, AirPods
   * moved the microphone to the hands-free profile (16 kHz call sound) and the speaker case ran
   * through Apple's echo cancellation, which also sounds like a call: «записал голос, это было
   * ужасно» (user, 2026-12-24).
   *
   * `echoCancel` (a studio switch, off by default) brings the echo cancellation back for recording
   * with the beat on the phone's speaker: the beat stays out of the take, the voice gets worse.
   */
  static async create(echoCancel = false): Promise<VoiceRecorder> {
    let onSpeaker = true;
    let route: VoiceRoute | null = null;
    try {
      route = VoiceSession ? await VoiceSession.configureForRecording() : null;
    } catch (e) {
      logError(e, 'voice session');
    }
    if (route) onSpeaker = route.onSpeaker;
    else {
      try {
        const a = nativeAudio()!;
        const info = await a.AudioManager.getDevicesInfo();
        const outs = info.currentOutputs ?? [];
        if (outs.length) onSpeaker = outs.some((d) => /speaker|receiver/i.test(`${d.category} ${d.name}`));
      } catch {
        // Unknown route: assume the speaker.
      }
    }
    lastRecording = { route, onSpeaker, echoCancel: echoCancel && onSpeaker, at: Date.now() };
    return new VoiceRecorder(onSpeaker, echoCancel && onSpeaker, route);
  }

  /** The beat plays from the phone's speaker: the microphone hears it too. */
  readonly onSpeaker: boolean;
  /** Echo cancellation is on (the beat plays from the phone's speaker and the switch is on). */
  readonly cancelsEcho: boolean;
  /** What iOS set: microphone, output, sample rate (null on Android / older builds). */
  readonly route: VoiceRoute | null;

  private constructor(onSpeaker: boolean, cancelEcho: boolean, route: VoiceRoute | null) {
    const a = nativeAudio()!;
    this.onSpeaker = onSpeaker;
    this.cancelsEcho = cancelEcho;
    this.route = route;
    // Android: «voicePerformance» is the low-latency singing path without call processing.
    this.rec = new a.AudioRecorder({ iosVoiceProcessing: cancelEcho, androidInputPreset: cancelEcho ? 'voiceCommunication' : 'voicePerformance' });
    this.rec.enableFileOutput({ format: a.FileFormat.M4A, preset: a.FilePreset.High, channelCount: 1, directory: a.FileDirectory.Cache });
    this.rec.onAudioReady({ sampleRate: 48000, bufferLength: 2400, channelCount: 1 }, (e) => {
      const data = e.buffer.getChannelData(0);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
      const rms = Math.sqrt(sum / Math.max(1, data.length));
      const db = 20 * Math.log10(Math.max(1e-6, rms));
      this.peak = Math.max(this.peak, Math.max(0, Math.min(1, (db + 60) / 60)));
    });
  }

  /** The level since the last read (the studio samples it every 100 ms). */
  takeLevel() {
    this.level = this.peak;
    this.peak = 0;
    return this.level;
  }

  /** Seconds the microphone signal arrives late. */
  get inputLatency() {
    return this.rec.inputLatency || 0;
  }

  async start() {
    const r = await this.rec.start();
    if (r.status === 'error') throw new Error(r.message);
  }

  /** Stops and returns the file (file:// URI) and its length, or null when nothing was recorded. */
  async stop(): Promise<{ uri: string; seconds: number } | null> {
    const r = await this.rec.stop();
    this.rec.clearOnAudioReady();
    if (r.status === 'error') throw new Error(r.message);
    const path = r.paths[0];
    if (!path) return null;
    return { uri: path.startsWith('file://') ? path : `file://${path}`, seconds: r.duration };
  }

  dispose() {
    this.rec.clearOnAudioReady();
  }
}
