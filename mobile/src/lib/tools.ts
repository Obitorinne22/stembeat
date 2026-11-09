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
