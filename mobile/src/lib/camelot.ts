// Keys on the Camelot wheel, for the DJ console: «A minor» → 8A. Two keys mix without clashing when
// they share the number, or the letter and a neighbouring number (8A with 7A, 9A or 8B).
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS: Record<string, string> = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#' };
/** Camelot number of a minor key by its root's pitch class (C = 0). */
const MINOR_NUM: Record<number, number> = { 9: 8, 4: 9, 11: 10, 6: 11, 1: 12, 8: 1, 3: 2, 10: 3, 5: 4, 0: 5, 7: 6, 2: 7 };

export type Key = { pc: number; minor: boolean };

/** Parse the server's key («A minor», «C# major») or a short one («Am», «C#»). */
export function parseKey(key: string | null | undefined): Key | null {
  if (!key) return null;
  const m = /^([A-G])([#b]?)\s*(m|min|minor|maj|major)?$/i.exec(key.trim());
  if (!m) return null;
  let note = m[1].toUpperCase() + (m[2] ?? '');
  note = FLATS[note] ?? note;
  const pc = NOTES.indexOf(note);
  if (pc < 0) return null;
  const mode = (m[3] ?? '').toLowerCase();
  return { pc, minor: mode === 'm' || mode.startsWith('min') };
}

export function shiftKey(k: Key, semitones: number): Key {
  return { pc: (((k.pc + semitones) % 12) + 12) % 12, minor: k.minor };
}

export function camelot(k: Key): { num: number; letter: 'A' | 'B' } {
  // A major key shares its number with its relative minor, three semitones down.
  return k.minor ? { num: MINOR_NUM[k.pc], letter: 'A' } : { num: MINOR_NUM[(k.pc + 9) % 12], letter: 'B' };
}

export const camelotLabel = (k: Key) => {
  const c = camelot(k);
  return `${c.num}${c.letter}`;
};

export const keyLabel = (k: Key) => `${NOTES[k.pc]}${k.minor ? 'm' : ''}`;

export function compatible(a: Key, b: Key) {
  const x = camelot(a);
  const y = camelot(b);
  if (x.num === y.num) return true;
  const d = Math.abs(x.num - y.num);
  return x.letter === y.letter && (d === 1 || d === 11);
}

/** The shift of `base` (−6..+6 semitones, nearest to `current`) that mixes with `target`, or null. */
export function matchShift(base: Key, target: Key, current = 0): number | null {
  for (const s of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8, -8, 9, -9, 10, -10, 11, -11, 12, -12]) {
    const t = current + s;
    if (Math.abs(t) > 6) continue;
    if (compatible(shiftKey(base, t), target)) return t;
  }
  return null;
}

/** The 12 minor keys around the wheel (1A..12A) as keys, for the key picker. */
export const WHEEL: Key[] = Array.from({ length: 12 }, (_, i) => {
  const pc = Number(Object.keys(MINOR_NUM).find((p) => MINOR_NUM[Number(p)] === i + 1));
  return { pc, minor: true };
});
