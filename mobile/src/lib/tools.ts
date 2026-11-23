// Per-track tool settings (Темп, Тон, Луп, Метроном, Эффекты) and per-stem console settings (Пульт).
import type { StemId } from '@/theme';

export type Tools = {
  tempo: number; // playback rate, 0.5..1.25
  keepKey: boolean;
  key: number; // semitones, -3..+3
  keepTempo: boolean;
  loop: 0 | 1 | 2 | 3; // off, 4, 8, 16 bars
  smoothLoop: boolean;
  metro: boolean;
  accent: boolean;
  fx: { reverb: number; echo: number; filter: number; limit: number }; // 0..1, filter 0.5 = off
  normalize: boolean;
};

export type StripSettings = { high: number; low: number; pan: number }; // 0..1, 0.5 = flat / centre

export const DEFAULT_TOOLS: Tools = {
  tempo: 1,
  keepKey: true,
  key: 0,
  keepTempo: true,
  loop: 0,
  smoothLoop: true,
  metro: false,
  accent: true,
  fx: { reverb: 0, echo: 0, filter: 0.5, limit: 0.6 },
  normalize: true,
};

export const DEFAULT_STRIP: StripSettings = { high: 0.5, low: 0.5, pan: 0.5 };

export const TEMPOS = [0.5, 0.75, 0.9, 1, 1.25];
export const KEYS = [-3, -2, -1, 0, 1, 2, 3];
export const LOOPS = ['Выкл', '4 такта', '8 тактов', '16 тактов'] as const;

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** «A minor» shifted by n semitones → «B minor». */
export function transposeKey(key: string | null, semitones: number) {
  if (!key) return null;
  const [note, mode] = key.split(' ');
  const i = NOTES.indexOf(note);
  if (i < 0) return key;
  return `${NOTES[(i + semitones + 120) % 12]}${mode ? ` ${mode}` : ''}`;
}

export const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/** Fader position 0..1 → dB label like the console in the mockup (1 = 0 dB, 0 = -∞). */
export function volumeDb(v: number) {
  if (v <= 0) return '-∞';
  return (20 * Math.log10(v)).toFixed(1);
}

export type StripMap = Record<StemId, StripSettings>;

/** Playback rate the players run at: Темп, times Тон when «Сохранять темп» is off (varispeed). */
export function playbackRate(t: Tools) {
  return t.key && !t.keepTempo ? t.tempo * 2 ** (t.key / 12) : t.tempo;
}

/** The phone keeps the pitch only when it is not doing the Тон shift itself (varispeed). */
export function correctsPitch(t: Tools) {
  return t.key && !t.keepTempo ? false : t.keepKey;
}

/**
 * Server-side sound for the stems (Тон with tempo kept, reverb, echo, filter) as a query string,
 * '' when everything is neutral and the plain stems are enough.
 */
export function colorQuery(t: Tools) {
  const q: string[] = [];
  if (t.key && t.keepTempo) q.push(`pitch=${t.key}`);
  if (t.fx.reverb > 0.01) q.push(`reverb=${t.fx.reverb.toFixed(2)}`);
  if (t.fx.echo > 0.01) q.push(`echo=${t.fx.echo.toFixed(2)}`);
  if (Math.abs(t.fx.filter - 0.5) > 0.03) q.push(`filter=${t.fx.filter.toFixed(2)}`);
  return q.join('&');
}

/** Everything the server applies to the exported file, so it sounds like the app. */
export function exportFx(t: Tools) {
  const vari = t.key && !t.keepTempo;
  return {
    pitch: t.key,
    reverb: t.fx.reverb,
    echo: t.fx.echo,
    filter: t.fx.filter,
    limit: t.fx.limit,
    normalize: t.normalize,
    tempo: vari ? t.tempo * 2 ** (t.key / 12) : t.tempo,
  };
}

/** Пульт for one stem as a query string (ВЫС, НИЗ, ПАН), '' when flat and centred. */
export function stripQuery(s: StripSettings) {
  const q: string[] = [];
  if (Math.abs(s.high - 0.5) > 0.03) q.push(`high=${s.high.toFixed(2)}`);
  if (Math.abs(s.low - 0.5) > 0.03) q.push(`low=${s.low.toFixed(2)}`);
  if (Math.abs(s.pan - 0.5) > 0.03) q.push(`pan=${s.pan.toFixed(2)}`);
  return q.join('&');
}
