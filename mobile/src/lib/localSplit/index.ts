// Splitting a track into stems in the phone itself (trial, 2026-12-26): no upload, no server, the
// file never leaves the phone. The stems land as WAV files next to the track and play through the
// same deck as stems from the server.
//
// Two graphs, both SCNet (MIT code and weights): «Быстро» (13 MB) and «Качество» (45 MB). On the
// 50 MUSDB18 test excerpts both separate vocals more cleanly than the server's current split.
// How fast a given phone is, only a run on it tells: measurePhone() times one segment.
import { File } from 'expo-file-system';

import { note } from '../crashlog';
import { nativeAudio } from '../engine';
import { sourceUri } from '../files';
import { useStore } from '../store';
import { tr } from '@/lib/i18n';
import { STEM_ORDER } from '@/theme';
import { demix, STEMS } from './demix';
import { canSplitLocally, closeSessions, openSession, runSegment, type Accel, type LocalModel } from './runtime';
import { deleteLocalStems, dirOf } from './paths';
import { WavWriter } from './wav';

export { canSplitLocally, type LocalModel, type Accel };
export { deleteLocalStems, localStemUri } from './paths';

const RATE = 44100;
const SEGMENT = 485100; // 11 s, the graph's fixed input
/** Every sample heard twice: half the work of the reference four, at a cost in SDR measured as small. */
export const DEFAULT_STEP = 0.5;

const running = new Map<string, { aborted: boolean }>();

export const isSplittingLocally = (trackId: string) => running.has(trackId);

/** «Отменить» on the progress screen: stops after the segment in work. */
export function cancelLocalSplit(trackId: string) {
  const r = running.get(trackId);
  if (r) r.aborted = true;
}

export type LocalResult = { model: LocalModel; accel: Accel; seconds: number; duration: number; step: number };

/**
 * Splits the track in the phone. Progress goes to the track in the store (the progress screen
 * shows it). A track that was only listened to stays playable if it fails or is stopped.
 */
export async function splitOnPhone(
  trackId: string,
  { model = 'scnet', accel = 'cpu', step = DEFAULT_STEP }: { model?: LocalModel; accel?: Accel; step?: number } = {},
): Promise<LocalResult | null> {
  const { tracks, updateTrack } = useStore.getState();
  const t = tracks.find((x) => x.id === trackId);
  if (!t || running.has(trackId)) return null;
  const uri = sourceUri(t);
  const wasPlain = !!t.plain;
  const back = (splitError: string | null) =>
    wasPlain
      ? updateTrack(trackId, { status: 'done', progress: 1, stage: '', plain: true, splitError })
      : updateTrack(trackId, { status: 'failed', stage: tr('Не получилось'), error: splitError });
  if (!uri) {
    back(tr('Файл трека не нашёлся в телефоне. Загрузи его заново.'));
    return null;
  }
  const signal = { aborted: false };
  running.set(trackId, signal);
  updateTrack(trackId, { status: 'running', progress: 0, stage: tr('Разделяем в телефоне'), stemsReady: [], error: null, splitError: null });
  note(`в телефоне: старт ${model} ${accel}`);
  const writers: WavWriter[] = [];
  const t0 = Date.now();
  try {
    const audio = nativeAudio();
    if (!audio) throw new Error('no audio engine');
    const buf = await audio.decodeAudioData(uri, RATE);
    const left = buf.getChannelData(0);
    const right = buf.numberOfChannels > 1 ? buf.getChannelData(1) : left;
    const duration = left.length / RATE;
    const session = await openSession(model, accel);
    const dir = dirOf(trackId);
    if (dir.exists) dir.delete();
    dir.create({ intermediates: true, idempotent: true });
    STEMS.forEach((s) => writers.push(new WavWriter(new File(dir, `${s}.wav`), 2, RATE)));
    let shown = -1;
    await demix(
      [left, right],
      (input, C, L) => runSegment(session, input, C, L),
      async (_at, stems) => {
        for (let s = 0; s < stems.length; s++) await writers[s].write(stems[s]);
      },
      {
        segment: SEGMENT,
        step,
        signal,
        onProgress: (p) => {
          const pct = Math.floor(p * 100);
          if (pct === shown) return;
          shown = pct;
          updateTrack(trackId, { progress: p * 0.99, stage: tr('Разделяем в телефоне · {0}%', { 0: pct }) });
        },
      },
    );
    writers.forEach((w) => w.close());
    const seconds = (Date.now() - t0) / 1000;
    const result: LocalResult = { model, accel, seconds, duration, step };
    updateTrack(trackId, {
      status: 'done',
      progress: 1,
      stage: '',
      plain: false,
      jobId: null,
      duration,
      stemsReady: [...STEM_ORDER],
      localStems: { model, accel, seconds, step, at: Date.now() },
    });
    note(`в телефоне: готово за ${Math.round(seconds)} с (трек ${Math.round(duration)} с)`);
    return result;
  } catch (e) {
    writers.forEach((w) => w.abort());
    deleteLocalStems(trackId);
    if ((e as Error)?.name === 'AbortError') {
      note('в телефоне: остановлено');
      back(null);
      return null;
    }
    note(`в телефоне: ошибка ${String((e as Error)?.message ?? e).slice(0, 40)}`);
    back(tr('Не получилось разделить в телефоне. Можно разделить на сервере.'));
    return null;
  } finally {
    running.delete(trackId);
    void closeSessions();
  }
}

export type PhoneSpeed = { model: LocalModel; accel: Accel; perSegment: number; perTrack: number };

/**
 * How long this phone takes: one warm segment timed, scaled to a 3-minute track at DEFAULT_STEP.
 * The first run (loading, warming up) is not counted.
 */
export async function measurePhone(model: LocalModel, accel: Accel = 'cpu'): Promise<PhoneSpeed> {
  try {
    const session = await openSession(model, accel);
    const input = new Float32Array(2 * SEGMENT);
    for (let i = 0; i < input.length; i++) input[i] = Math.sin(i * 0.05) * 0.5 + (Math.random() - 0.5) * 0.2;
    await runSegment(session, input, 2, SEGMENT);
    const t0 = Date.now();
    await runSegment(session, input, 2, SEGMENT);
    const perSegment = (Date.now() - t0) / 1000;
    return { model, accel, perSegment, perTrack: perSegment * segmentsFor(180) };
  } finally {
    void closeSessions();
  }
}

/** Segments demix() runs over a track of `seconds` at `step`. */
export function segmentsFor(seconds: number, step = DEFAULT_STEP): number {
  const N = Math.round(seconds * RATE);
  const hop = Math.floor(SEGMENT * step);
  const border = SEGMENT - hop;
  const M = N > 2 * border ? N + 2 * border : N;
  return Math.max(1, Math.ceil((M - SEGMENT) / hop) + 1);
}
