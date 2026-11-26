// Hella Sound theme («ксерокс-зин»): toner black, paper white, one signal red; stems keep their colors.
// Base scales come from the Astryx Neutral port in ./tokens.ts. Screens never use raw hex values.
import type { TextStyle } from 'react-native';
import { brandFont, brandMotion, brandType, spacing, stem, studio } from './tokens';

export { brandFont, brandMotion, brandRadius, brandType, motion, radius, size, spacing, stem, studio } from './tokens';

export type StemId = keyof typeof stem;
export const STEM_ORDER: StemId[] = ['vocals', 'drums', 'bass', 'other'];
export const STEM_LABEL: Record<StemId, string> = {
  vocals: 'Вокал',
  drums: 'Ударные',
  bass: 'Бас',
  other: 'Остальное',
};

/** Screen side padding from the mockups (24pt). */
export const GUTTER = spacing[6];

/** Text presets. Oswald = uppercase display, Manrope = text and numbers (tabular digits). */
export const type = {
  display: {
    fontFamily: brandFont.heading,
    ...brandType.display,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    color: studio.textPrimary,
  },
  title: {
    fontFamily: brandFont.heading,
    fontSize: 28,
    lineHeight: 32,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    color: studio.textPrimary,
  },
  button: {
    fontFamily: brandFont.headingSemi,
    fontSize: 13,
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
  tab: {
    fontFamily: brandFont.display,
    ...brandType.tab,
    textTransform: 'uppercase',
  },
  body: { fontFamily: brandFont.regular, ...brandType.body, color: studio.textPrimary },
  bodyStrong: { fontFamily: brandFont.semibold, ...brandType.body, color: studio.textPrimary },
  caption: { fontFamily: brandFont.regular, ...brandType.caption, color: studio.textSecondary },
  label: {
    fontFamily: brandFont.semibold,
    ...brandType.label,
    textTransform: 'uppercase',
    color: studio.textSecondary,
  },
  mono: { fontFamily: brandFont.mono, fontSize: 12, color: studio.textSecondary, fontVariant: ['tabular-nums'] },
  /** Times and values: bold, tabular, like «0:48 | 1:36». */
  num: { fontFamily: brandFont.numeric, fontSize: 15, color: studio.textPrimary, fontVariant: ['tabular-nums'] },
} satisfies Record<string, TextStyle>;

export const motionSpec = brandMotion;
