// StemBeat v3 theme: near-black, white UI, color only from the 4 stems.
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
    fontFamily: brandFont.display,
    ...brandType.display,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    color: studio.textPrimary,
  },
  title: {
    fontFamily: brandFont.display,
    fontSize: 28,
    lineHeight: 32,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    color: studio.textPrimary,
  },
  button: {
    fontFamily: brandFont.display,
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
