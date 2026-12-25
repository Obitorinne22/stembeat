// Студия: vocal takes recorded over a track, their effects and the final mix.
// Recording and playback run on the phone (expo-audio in Expo Go, the native engine in the StemBeat
// build, where EQ / reverb / echo / «Рация» also play live: liveFxOf). The other effects, «Автотюн» and the
// final mix are rendered by the server (backend/app/vocal.py).
import { File, Paths } from 'expo-file-system';

import { STEM_ORDER } from '@/theme';
import type { ClipFx } from './engine';
import { apiFetch, errorText, postFile } from './api';
import { useAuth } from './auth';
import { dir, safeName } from './files';
import type { HeardLine } from './lyrics';
import { effectiveMix, toolsOf, useStore, type Track, type TrackExport } from './store';
import { colorQuery, exportFx, transposeKey } from './tools';
import { tr } from '@/lib/i18n';

export type VocalFx = {
  gain: number; // dB -12..12
  clean: number; // 0..1 noise reduction
  comp: number; // 0..1
  low: number; // dB -12..12
  presence: number; // dB -12..12
  air: number; // dB -12..12
  deess: number; // 0..1
  reverb: number; // 0..1
  echo: number; // 0..1
  double: number; // 0..1
  tune: number; // 0..1, «Автотюн»
  pitch: number; // semitones -12..12
  radio: boolean;
};

export const NEUTRAL_FX: VocalFx = {
  gain: 0,
  clean: 0,
  comp: 0,
  low: 0,
  presence: 0,
  air: 0,
  deess: 0,
  reverb: 0,
  echo: 0,
  double: 0,
  tune: 0,
  pitch: 0,
  radio: false,
};

export type VocalPresetId = 'raw' | 'clean' | 'studio' | 'rap' | 'hall' | 'tune' | 'radio';

export const VOCAL_PRESETS: { id: VocalPresetId; label: string; fx: Partial<VocalFx> }[] = [
  { id: 'raw', get label() { return tr('Без обработки'); }, fx: {} },
  { id: 'clean', get label() { return tr('Чистый'); }, fx: { clean: 0.4, comp: 0.35, deess: 0.3 } },
  { id: 'studio', get label() { return tr('Студия'); }, fx: { clean: 0.4, comp: 0.55, presence: 3, air: 2, deess: 0.4, reverb: 0.25 } },
  { id: 'rap', get label() { return tr('Рэп'); }, fx: { clean: 0.4, comp: 0.75, low: -2, presence: 4, air: 1.5, deess: 0.5, double: 0.25, reverb: 0.1 } },
  { id: 'hall', get label() { return tr('Зал'); }, fx: { clean: 0.3, comp: 0.5, presence: 2, reverb: 0.65, echo: 0.4 } },
  { id: 'tune', get label() { return tr('Автотюн'); }, fx: { clean: 0.4, comp: 0.6, presence: 3, deess: 0.4, tune: 1, reverb: 0.2 } },
  { id: 'radio', get label() { return tr('Рация'); }, fx: { comp: 0.6, radio: true, gain: 2 } },
];

export const presetFx = (id: VocalPresetId): VocalFx => ({
  ...NEUTRAL_FX,
  ...VOCAL_PRESETS.find((p) => p.id === id)?.fx,
});

export type StudioTake = {
  id: string;
  name: string;
  /** The raw recording (M4A) in the app's documents/takes. */
  file: string;
  /** The same take on the server, once uploaded. The server can lose it; then it is sent again. */
  serverId?: string;
  createdAt: number;
  /** Where the beat was when recording started, seconds. */
  recordedAt: number;
  /** «Сдвиг»: moves the take against the beat, seconds (-0.5..0.5). Fixes Bluetooth/phone latency. */
  nudge: number;
  /** Length of the recording, seconds. */
  duration: number;
  trimStart: number;
  trimEnd: number;
  volume: number; // 0..1.5
  on: boolean;
  preset: VocalPresetId | null;
  fx: VocalFx;
  /** Loudness every 0.1 s while recording (0..1), drawn as the take's waveform. */
  levels: number[];
};

export const takeStart = (k: StudioTake) => k.recordedAt + k.nudge;
/** Where the used part of the take sits on the beat, seconds. */
export const takeIn = (k: StudioTake) => takeStart(k) + k.trimStart;
export const takeOut = (k: StudioTake) => takeStart(k) + k.trimEnd;

/**
 * A take dragged by `d` seconds, kept on the track. Near a whole number of beats it snaps to it, so a
 * take that sat in the groove still does after the move; `whole` allows only whole beats (the
 * overview, where a pixel is half a second).
 */
export function moveShift(k: StudioTake, d: number, length: number, bpm: number | null, whole = false) {
  const lo = -takeIn(k);
  const hi = Math.max(lo, length - 0.5 - takeIn(k));
  if (bpm && bpm > 30) {
    const beat = 60 / bpm;
    const at = Math.round(d / beat) * beat;
    if (at >= lo && at <= hi && (whole || Math.abs(d - at) < 0.06)) return at;
  }
  return Math.max(lo, Math.min(hi, d));
}

export const fxOf = (k: StudioTake): VocalFx => ({ ...NEUTRAL_FX, ...k.fx });
export const hasFx = (fx: VocalFx) =>
  (Object.keys(NEUTRAL_FX) as (keyof VocalFx)[]).some((key) => fx[key] !== NEUTRAL_FX[key]);
/** Echo and reverb ring out after the take; the rendered file is this much longer. */
export const tailOf = (fx: VocalFx) => (fx.reverb > 0.01 || fx.echo > 0.01 ? 2.5 : 0);

export function takeUri(k: StudioTake): string | null {
  try {
    const f = new File(Paths.document, 'takes', k.file);
    return f.exists ? f.uri : null;
  } catch {
    return null;
  }
}

/** Keep a fresh recording in the app's documents (the recorder writes to a cache folder). */
export function keepTake(uri: string): string {
  const name = `${Date.now().toString(36)}${/\.[a-z0-9]{2,4}$/i.exec(uri)?.[0] ?? '.m4a'}`;
  new File(uri).copySync(new File(dir('takes'), name));
  return name;
}

export function dropTakeFile(k: StudioTake) {
  try {
    const f = new File(Paths.document, 'takes', k.file);
    if (f.exists) f.delete();
  } catch {
    // Already gone.
  }
}

/** The track's own key, moved with «Тон». */
export const beatKey = (t: Track) => transposeKey(t.key, toolsOf(t).key);
/** The key «Автотюн» snaps to: chosen by hand, else the beat's. */
export const tuneKey = (t: Track) => t.voiceKey ?? beatKey(t);

/** The take's server copy; uploads it when missing (or `again` after the server lost it). */
async function serverTake(track: Track, k: StudioTake, again = false): Promise<string> {
  if (k.serverId && !again) return k.serverId;
  const uri = takeUri(k);
  if (!uri) throw new Error(tr('Запись дубля не найдена на телефоне'));
  const res = await postFile('/takes', { uri, name: k.file, mimeType: 'audio/mp4' });
  if (!res.ok) throw new Error(await errorText(res));
  const { id } = (await res.json()) as { id: string };
  useStore.getState().updateTake(track.id, k.id, { serverId: id });
  return id;
}

/**
 * «Распознать текст»: the words of the take's used part, heard by the server (Whisper), as lines
 * placed on the beat. `hint`: the lyrics typed so far, so names and slang come out spelled the same.
 */
export async function transcribeTake(track: Track, k: StudioTake, hint: string): Promise<HeardLine[]> {
  const body = JSON.stringify({
    trim_start: Number(k.trimStart.toFixed(2)),
    trim_end: Number(k.trimEnd.toFixed(2)),
    hint: hint.slice(-2000),
  });
  const post = (id: string) =>
    apiFetch(`/takes/${id}/transcribe`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  let res = await post(await serverTake(track, k));
  if (res.status === 404) {
    // FastAPI's own «Not Found» = this server has no such route yet; a lost take has our text.
    const why = await errorText(res);
    if (/^not found$/i.test(why.trim())) throw new Error(tr('Распознавание текста появится после обновления сервера. Пока текст можно вписать вручную.'));
    res = await post(await serverTake(track, k, true));
  }
  if (!res.ok) throw new Error(await errorText(res));
  const out = (await res.json()) as { lines?: HeardLine[] };
  return out.lines ?? [];
}

function fxQuery(fx: VocalFx) {
  return (Object.keys(NEUTRAL_FX) as (keyof VocalFx)[])
    .filter((key) => fx[key] !== NEUTRAL_FX[key])
    .map((key) => `${key}=${typeof fx[key] === 'number' ? Number((fx[key] as number).toFixed(2)) : fx[key]}`);
}

/**
 * The take trimmed and with its effects, as an MP3 in the cache, for listening in the studio.
 * Starts at trimStart (and runs tailOf(fx) past trimEnd).
 */
export async function renderPreview(track: Track, k: StudioTake, only?: VocalFx): Promise<string> {
  const fx = only ?? fxOf(k);
  const q = [
    `trim_start=${k.trimStart.toFixed(2)}`,
    `trim_end=${k.trimEnd.toFixed(2)}`,
    ...(track.jobId && !track.demo ? [`job_id=${track.jobId}`] : []),
    ...(tuneKey(track) ? [`key=${encodeURIComponent(tuneKey(track)!)}`] : []),
    ...fxQuery(fx),
  ].join('&');
  const cache = new File(Paths.cache, `take-${k.id}-${hash(q)}.mp3`);
  if (cache.exists) return cache.uri;
  let id = await serverTake(track, k);
  let res = await apiFetch(`/takes/${id}.mp3?${q}`);
  if (res.status === 404) {
    id = await serverTake(track, k, true);
    res = await apiFetch(`/takes/${id}.mp3?${q}`);
  }
  if (!res.ok) throw new Error(await errorText(res));
  cache.write(new Uint8Array(await res.arrayBuffer()));
  return cache.uri;
}

function hash(s: string) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/**
 * «Свести»: the beat at the studio's level with all switched-on takes, saved to Медиатека → Готовые.
 * One button does the engineer's part (plan point 2): a take left «Без обработки» goes through the
 * «Чистый» chain, the server levels the voice over the beat and masters the song loud (polish).
 */
export async function renderStudioMix(track: Track, format: 'mp3' | 'wav'): Promise<TrackExport> {
  const takes = (track.takes ?? []).filter((k) => k.on && k.trimEnd > k.trimStart);
  if (!takes.length) throw new Error(tr('Нет включённых дублей: запиши голос или включи дубль'));
  const beatLevel = track.studioBeat ?? 1;
  const mix = effectiveMix(track);
  const tools = toolsOf(track);
  const body = (ids: string[]) =>
    JSON.stringify({
      job_id: track.jobId,
      volumes: Object.fromEntries(STEM_ORDER.map((s) => [s, mix[s] * beatLevel])),
      beat_fx: colorQuery(tools) || exportFx(tools).eq ? exportFx(tools) : null,
      key: tuneKey(track),
      format,
      polish: true,
      takes: takes.map((k, i) => ({
        id: ids[i],
        start: takeStart(k),
        trim_start: k.trimStart,
        trim_end: k.trimEnd,
        volume: k.volume,
        fx: hasFx(fxOf(k)) ? fxOf(k) : presetFx('clean'),
      })),
    });
  const send = (ids: string[]) =>
    apiFetch('/studio/mix', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body(ids) });

  let ids = await Promise.all(takes.map((k) => serverTake(track, k)));
  let res = await send(ids);
  if (res.status === 404 && (await errorText(res.clone(), true)).includes('Дубль')) {
    // The server was restarted on another folder or cleaned: send the takes again.
    ids = await Promise.all(takes.map((k) => serverTake(track, k, true)));
    res = await send(ids);
  }
  if (!res.ok) throw new Error(await errorText(res));
  const author = useAuth.getState().profile?.username;
  const base = tr('{0}{1} (Студия)', { 0: author ? `${safeName(author)} - ` : '', 1: safeName(track.title) });
  const file = new File(dir('exports'), `${base} ${Date.now().toString(36)}.${format}`);
  file.write(new Uint8Array(await res.arrayBuffer()));
  return { file: file.name, format, at: Date.now(), label: tr('Студия') };
}

/** Parts of VocalFx only the server can do (noise reduction, compressor, de-esser, tune). */
const SERVER_ONLY: (keyof VocalFx)[] = ['clean', 'comp', 'deess', 'tune'];

/** The take needs the server for some of its effects (with the native engine). */
export const needsServer = (fx: VocalFx) => SERVER_ONLY.some((key) => fx[key] !== NEUTRAL_FX[key]);

/** Only the server's part of the effects: the native engine renders just this and plays the rest live. */
export function serverPartOf(fx: VocalFx): VocalFx {
  const out: VocalFx = { ...NEUTRAL_FX };
  SERVER_ONLY.forEach((key) => {
    (out as Record<string, unknown>)[key] = fx[key];
  });
  return out;
}

/**
 * Native engine: what the phone plays live on top of the take (or on top of the server's render of
 * the clean-up / compressor / de-esser / tune part). Every slider but those four acts while the
 * finger moves; before, any of them sent the whole take to the server and the raw take played
 * until it came back («ползунки не работают», user 2026-12-24).
 */
export function liveFxOf(fx: VocalFx): ClipFx {
  return {
    gain: fx.gain,
    low: fx.low,
    presence: fx.presence,
    air: fx.air,
    reverb: fx.reverb,
    echo: fx.echo,
    radio: fx.radio,
    pitch: fx.pitch,
    double: fx.double,
  };
}
