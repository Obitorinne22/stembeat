// Студия, native engine: the microphone through react-native-audio-api's recorder. Compared with the
// expo-audio recorder it knows its input latency and starts on the same clock as the beat, so a take
// lands on the beat by itself (the «Сдвиг» slider is left for Bluetooth headphones).
// Expo Go has no engine: the studio screen keeps using expo-audio's recorder there.
import { nativeAudio } from './engine';

type Recorder = InstanceType<NonNullable<ReturnType<typeof nativeAudio>>['AudioRecorder']>;

export class VoiceRecorder {
  private rec: Recorder;
  private peak = 0;
  /** Loudness 0..1 (like expo-audio metering mapped from -60..0 dB), for the meter and the take wave. */
  level = 0;

  /**
   * A recorder for the current route. On the phone's own speaker the microphone also hears the beat:
   * a take played back had the beat's kicks in it as «удары» (user report, 2026-11-28). Then the
   * recorder runs through Apple's voice processing (echo cancellation), which takes the speaker's
   * sound out of the microphone. With headphones the raw microphone is kept (better quality).
   */
  static async create(): Promise<VoiceRecorder> {
    let onSpeaker = true;
    try {
      const a = nativeAudio()!;
      const info = await a.AudioManager.getDevicesInfo();
      const outs = info.currentOutputs ?? [];
      if (outs.length) onSpeaker = outs.some((d) => /speaker|receiver/i.test(`${d.category} ${d.name}`));
    } catch {
      // Unknown route: assume the speaker, the safe side for a clean take.
    }
    return new VoiceRecorder(onSpeaker);
  }

  /** Echo cancellation is on (the beat plays from the phone's speaker). */
  readonly cancelsEcho: boolean;

  private constructor(cancelEcho: boolean) {
    const a = nativeAudio()!;
    this.cancelsEcho = cancelEcho;
    this.rec = new a.AudioRecorder({ iosVoiceProcessing: cancelEcho, androidInputPreset: cancelEcho ? 'voiceCommunication' : 'voicePerformance' });
    this.rec.enableFileOutput({ format: a.FileFormat.M4A, preset: a.FilePreset.High, channelCount: 1, directory: a.FileDirectory.Cache });
    this.rec.onAudioReady({ sampleRate: 44100, bufferLength: 2205, channelCount: 1 }, (e) => {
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
