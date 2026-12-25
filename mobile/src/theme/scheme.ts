// Light and dark. The palettes (studio, dock, stem, type and every StyleSheet) are plain objects whose
// values are swapped in place when the theme changes, and the root layout then draws all screens
// again (its key). So a screen reads `studio.panel` as before and knows nothing about themes.
//
// The one rule: a colour must be read while drawing or inside themed(), never kept in a constant at
// the top of a file, and never read inside a Reanimated worklet (the worklet keeps its first copy).
import { Appearance } from 'react-native';

export type Scheme = 'light' | 'dark';

export const phoneScheme = (): Scheme => (Appearance.getColorScheme() === 'light' ? 'light' : 'dark');

let current: Scheme = phoneScheme();
export const scheme = () => current;
export const isLight = () => current === 'light';

const redo: (() => void)[] = [];

/**
 * An object (or a list) made from theme colours: made now, and made again inside the same object when
 * the theme changes. In the order the files were loaded, so one may use another.
 */
export function themed<T extends object>(make: () => T): T {
  const kept = make();
  redo.push(() => Object.assign(kept, make()));
  return kept;
}

/** Only the store calls this (lib/theme.ts); a screen drawn before it keeps the old colours. */
export function applyScheme(next: Scheme) {
  if (next === current) return;
  current = next;
  for (const run of redo) run();
}

const rgba = (rgb: string, a: number) => `rgba(${rgb},${Math.round(a * 1000) / 1000})`;

/** A see-through layer of the text's colour: paper over dark; ink over light, where less is enough. */
export const tint = (a: number) => (current === 'light' ? rgba('10,10,10', a * 0.55) : rgba('237,235,230', a));
/** The same in pure white / ink, for sheens, lines and rims. */
export const shine = (a: number) => (current === 'light' ? rgba('10,10,10', a * 0.55) : rgba('255,255,255', a));
/** A see-through layer of the background's colour, for shades and fades. */
export const veil = (a: number) => (current === 'light' ? rgba('244,242,237', a) : rgba('10,10,10', a));
