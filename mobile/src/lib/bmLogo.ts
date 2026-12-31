// The bess music «bm» ligature (user's logo, 2026-12-31): a b whose bowl runs on into the two arches of
// an m. Plain data, shared by the app (components/BmLogo.tsx) and the icon script (scripts/make-icons.mjs).
// The b follows the theme (ink in light, white in dark); the m is always red.

/** The m's red (user, 2026-12-31: «букву не оранжевой, а красной»); the same red as the app's logo red. */
export const BM_RED = '#E3262B';
export const BM_INK = '#121216';
export const BM_WHITE = '#FFFFFF';
export const BM_STROKE = 13;

/** The monogram's own box (stroke included). */
export const BM_BOX = { x: -4, y: -4, w: 128, h: 108 };

/** The b: stem, then the bowl (a full circle drawn as two half arcs). */
export const BM_B_STEM = 'M7 7 V93';
export const BM_B_BOWL = 'M7 70 A23 23 0 1 0 53 70 A23 23 0 1 0 7 70';
/** The m's two arches, each with its leg. */
export const BM_M_ARCH_1 = 'M53 70 A16 23 0 0 1 85 70 V93';
export const BM_M_ARCH_2 = 'M85 70 A16 23 0 0 1 117 70 V93';

/** Upper bounds of each stroke's length, for the draw-on animation (dash = length, offset length -> 0). */
export const BM_LEN = { stem: 88, bowl: 146, arch: 88 };

/** The wordmark «bess music», same stroke and caps, in its own box. */
export const WORD_BOX = { x: 0, y: 0, w: 556, h: 100 };
export const WORD_PATHS = [
  'M7 7 V93',
  'M7 70 A23 23 0 1 0 53 70 A23 23 0 1 0 7 70',
  'M79 70 H125 A23 23 0 1 0 119.6 84.8',
  'M178.5 52.75 A15 11.5 0 1 0 165.5 70 A15 11.5 0 1 1 152.5 87.25',
  'M233.5 52.75 A15 11.5 0 1 0 220.5 70 A15 11.5 0 1 1 207.5 87.25',
  'M279 93 V47',
  'M279 70 A16 23 0 0 1 311 70 V93',
  'M311 70 A16 23 0 0 1 343 70 V93',
  'M369 47 V70 A16 23 0 0 0 401 70',
  'M401 47 V93',
  'M454.5 52.75 A15 11.5 0 1 0 441.5 70 A15 11.5 0 1 1 428.5 87.25',
  'M482 47 V93',
  'M548.6 55.2 A23 23 0 1 0 548.6 84.8',
];
/** The dot of the i. */
export const WORD_DOT = { cx: 482, cy: 22, r: 8 };

const g = (stroke: string, paths: string[]) =>
  `<g fill="none" stroke="${stroke}" stroke-width="${BM_STROKE}" stroke-linecap="round" stroke-linejoin="round">${paths
    .map((d) => `<path d="${d}"/>`)
    .join('')}</g>`;

/** The monogram as SVG markup in its own box, for the icon script. */
export function bmMarkup(b: string, m: string = BM_RED) {
  return g(m, [BM_M_ARCH_1, BM_M_ARCH_2]) + g(b, [BM_B_STEM, BM_B_BOWL]);
}
