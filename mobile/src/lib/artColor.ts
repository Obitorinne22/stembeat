// The colour behind our logo on tracks without a cover (user, 2026-12-25: not grey, but deep dark
// burgundy, dark green and the like, nothing that hits the eyes). Eight hues of one darkness and
// close saturation, so any two sit together calmly. This is cover art only: buttons and panels keep
// the two colours of the app.
//
// The shade is picked from the track's id, so it is the same on every screen and never changes.
// Pure data: scripts/make-art.mjs renders the lock-screen pictures from the same table.
export type ArtColor = {
  id: string;
  /** The cover itself. */
  base: string;
  /** The quiet dot lattice on it. */
  dot: string;
  /** The same hue a step lighter, for a whole screen under a dark veil. */
  glow: string;
};

export const ART_COLORS: ArtColor[] = [
  { id: 'burgundy', base: '#451519', dot: '#632F32', glow: '#7C3137' },
  { id: 'forest', base: '#08301A', dot: '#244A33', glow: '#1F5A38' },
  { id: 'navy', base: '#14233F', dot: '#2C3C5B', glow: '#2D4977' },
  { id: 'cocoa', base: '#3D1E0C', dot: '#593825', glow: '#6F3F23' },
  { id: 'violet', base: '#301C45', dot: '#4A3661', glow: '#5B3C7A' },
  { id: 'petrol', base: '#002E35', dot: '#1D484F', glow: '#0D5762' },
  { id: 'plum', base: '#401630', dot: '#5D2F4A', glow: '#74325A' },
  { id: 'olive', base: '#282A07', dot: '#424422', glow: '#4E511D' },
];

export function artIndex(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  // Ids made one after another differ in the last letters only: mix, so neighbours get other colours.
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) % ART_COLORS.length;
}

export const artColor = (seed: string) => ART_COLORS[artIndex(seed)];
