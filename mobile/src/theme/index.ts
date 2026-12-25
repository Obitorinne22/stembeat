// Hella Sound theme («ксерокс-зин»): toner black, paper white, one signal red; stems keep their colors.
// Base scales come from the Astryx Neutral port in ./tokens.ts. Screens never use raw hex values.
import type { TextStyle } from 'react-native';
import { brandMotion, brandType, font, spacing, stem, studio } from './tokens';
import { themed } from './scheme';
import { tr } from '@/lib/i18n';

export { backgrounds, brandFont, brandMotion, brandRed, dock, font, brandRadius, brandType, motion, night, nightStem, radius, size, spacing, stem, studio } from './tokens';
export { isLight, scheme, shine, themed, tint, veil, type Scheme } from './scheme';

export type StemId = keyof typeof stem;
export const STEM_ORDER: StemId[] = ['vocals', 'drums', 'bass', 'other'];
export const STEM_LABEL: Record<StemId, string> = {
  get vocals() { return tr('Вокал'); },
  get drums() { return tr('Ударные'); },
  get bass() { return tr('Бас'); },
  get other() { return tr('Остальное'); },
};

/** Screen side padding from the mockups (24pt). */
export const GUTTER = spacing[6];

/** Text presets: the system face (SF Pro / Roboto) in sentence case, heavy headings like the
 * 2026-12-24 reference; numbers stay tabular. */
export const type = themed(() => ({
  display: {
    ...font.heading,
    ...brandType.display,
    letterSpacing: -0.8,
    color: studio.textPrimary,
  },
  title: {
    ...font.heading,
    fontSize: 28,
    lineHeight: 33,
    letterSpacing: -0.6,
    color: studio.textPrimary,
  },
  button: {
    ...font.headingSemi,
    fontSize: 15,
    letterSpacing: -0.1,
  },
  tab: {
    ...font.display,
    ...brandType.tab,
  },
  body: { ...font.regular, ...brandType.body, color: studio.textPrimary },
  bodyStrong: { ...font.semibold, ...brandType.body, color: studio.textPrimary },
  caption: { ...font.regular, ...brandType.caption, color: studio.textSecondary },
  label: {
    ...font.semibold,
    ...brandType.label,
    color: studio.textSecondary,
  },
  mono: { ...font.mono, fontSize: 12, color: studio.textSecondary, fontVariant: ['tabular-nums'] },
  /** Times and values: bold, tabular, like «0:48 | 1:36». */
  num: { ...font.numeric, fontSize: 15, color: studio.textPrimary, fontVariant: ['tabular-nums'] },
} satisfies Record<string, TextStyle>));

export const motionSpec = brandMotion;
