// The colour of the screen around a track without a cover (user, 2026-12-25): deep dark burgundy, dark
// green and the like, nothing that hits the eyes. The cover itself, our logo, stays black. Five
// hues only: burgundy, dark green, dark blue, petrol, plum; no brown, no olive (user, same day). Picked
// from the track's id, so a track always has its own.
export type ArtColor = {
  id: string;
  /** For a whole screen, under a dark veil (components/Backdrop.tsx). */
  glow: string;
  /** The same colour lit up: the soft lights that shine through glass panels. */
  light: string;
  /** Both again for the light theme: the same hues washed out, ink text reads on them. */
  day: string;
  dayLight: string;
};

export const ART_COLORS: ArtColor[] = [
  { id: 'burgundy', glow: '#7C3137', light: '#9C3F4B', day: '#E8C6C9', dayLight: '#DC9FA7' },
  { id: 'forest', glow: '#1F5A38', light: '#2C7A4E', day: '#C2DDCC', dayLight: '#93C7A9' },
  { id: 'navy', glow: '#2D4977', light: '#3D63A3', day: '#C6D2E9', dayLight: '#9AB1DC' },
  { id: 'petrol', glow: '#0D5762', light: '#17788A', day: '#BCDCE1', dayLight: '#8AC4CE' },
  { id: 'plum', glow: '#74325A', light: '#96447A', day: '#E4C6DA', dayLight: '#D19CC0' },
];

export function artIndex(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  // Ids made one after another differ in the last letters only: mix, so neighbours get other colours.
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) % ART_COLORS.length;
}

export const artColor = (seed: string) => ART_COLORS[artIndex(seed)];
