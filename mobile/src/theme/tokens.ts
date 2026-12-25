// StemBeat theme, ported from @astryxdesign/theme-neutral 0.7.11 (MIT, Meta).
// Generated from the package's token source. Do not import @astryxdesign/* in the app:
// those components are web-only (DOM + CSS). Use these tokens with React Native styles.

import { isLight, themed } from './scheme';

export const lightColors = {
  backgroundSurface: '#ffffff',
  backgroundBody: '#f1f1f1',
  backgroundCard: '#ffffff',
  backgroundPopover: '#ffffff',
  backgroundMuted: '#f1f1f1',
  accent: '#1b1b1b',
  accentMuted: '#d4d4d4',
  neutral: '#0000000F',
  overlay: '#00000080',
  overlayHover: '#0000000D',
  overlayPressed: '#0000001A',
  textPrimary: '#000000',
  textSecondary: '#474747',
  textDisabled: '#919191',
  textAccent: '#1b1b1b',
  onDark: '#ffffff',
  onLight: '#111111',
  onAccent: '#ffffff',
  onSuccess: '#ffffff',
  onError: '#ffffff',
  onWarning: '#111111',
  info: '#0074e2',
  infoMuted: '#b9d7ff',
  onInfo: '#ffffff',
  textInfo: '#0067ce',
  textSuccess: '#2f7d33',
  textWarning: '#836700',
  textError: '#c0262c',
  onInfoMuted: '#003978',
  onSuccessMuted: '#00490b',
  onWarningMuted: '#4b3900',
  onErrorMuted: '#76000c',
  iconAccent: '#1b1b1b',
  iconPrimary: '#000000',
  iconSecondary: '#6a6a6a',
  iconDisabled: '#919191',
  success: '#198100',
  warning: '#ffce2f',
  error: '#c9303a',
  successMuted: '#bce0bb',
  errorMuted: '#ffc4be',
  warningMuted: '#fae19e',
  border: '#00000014',
  borderEmphasized: '#d4d4d4',
  skeleton: '#f1f1f1',
  shadow: '#0000001A',
  tintHover: '#000000',
  backgroundRed: '#ffc4be',
  borderRed: '#ffaea7',
  iconRed: '#76000c',
  textRed: '#76000c',
  backgroundOrange: '#ffc7a1',
  borderOrange: '#ffc7a1',
  iconOrange: '#622700',
  textOrange: '#622700',
  backgroundYellow: '#fae19e',
  borderYellow: '#e3c36c',
  iconYellow: '#4b3900',
  textYellow: '#4b3900',
  backgroundGreen: '#bce0bb',
  borderGreen: '#aad4a9',
  iconGreen: '#00490b',
  textGreen: '#00490b',
  backgroundTeal: '#a9e2d6',
  borderTeal: '#90d7c8',
  iconTeal: '#00463d',
  textTeal: '#00463d',
  backgroundCyan: '#9ae2f4',
  borderCyan: '#85d5e9',
  iconCyan: '#004351',
  textCyan: '#004351',
  backgroundBlue: '#b9d7ff',
  borderBlue: '#a1caff',
  iconBlue: '#003978',
  textBlue: '#003978',
  backgroundPurple: '#f7d5ff',
  borderPurple: '#f3bfff',
  iconPurple: '#5c0e6c',
  textPurple: '#5c0e6c',
  backgroundPink: '#ffc0d7',
  borderPink: '#ffc0d7',
  iconPink: '#70003f',
  textPink: '#70003f',
  backgroundGray: '#e2e2e2',
  borderGray: '#d4d4d4',
  iconGray: '#474747',
  textGray: '#1b1b1b'
} as const;

export const darkColors: Record<keyof typeof lightColors, string> = {
  backgroundSurface: '#262626',
  backgroundBody: '#1b1b1b',
  backgroundCard: '#1b1b1b',
  backgroundPopover: '#1b1b1b',
  backgroundMuted: '#1b1b1b',
  accent: '#f1f1f1',
  accentMuted: '#474747',
  neutral: '#ffffff1A',
  overlay: '#000000CC',
  overlayHover: '#ffffff0D',
  overlayPressed: '#ffffff1A',
  textPrimary: '#ffffff',
  textSecondary: '#9e9e9e',
  textDisabled: '#525252',
  textAccent: '#f1f1f1',
  onDark: '#ffffff',
  onLight: '#111111',
  onAccent: '#111111',
  onSuccess: '#111111',
  onError: '#111111',
  onWarning: '#111111',
  info: '#6d9cfe',
  infoMuted: '#88bcff3D',
  onInfo: '#111111',
  textInfo: '#a1caff',
  textSuccess: '#90ca90',
  textWarning: '#eec448',
  textError: '#ffaea7',
  onInfoMuted: '#a1caff',
  onSuccessMuted: '#90ca90',
  onWarningMuted: '#eec448',
  onErrorMuted: '#ffaea7',
  iconAccent: '#f1f1f1',
  iconPrimary: '#ffffff',
  iconSecondary: '#9e9e9e',
  iconDisabled: '#525252',
  success: '#64af4c',
  warning: '#ffce2f',
  error: '#ff705d',
  successMuted: '#90ca903D',
  errorMuted: '#ff98903D',
  warningMuted: '#e2b6233D',
  border: '#ffffff1A',
  borderEmphasized: '#525252',
  skeleton: '#525252',
  shadow: '#0000004D',
  tintHover: '#ffffff',
  backgroundRed: '#5b2b28',
  borderRed: '#fa6762',
  iconRed: '#ff9890',
  textRed: '#ffaea7',
  backgroundOrange: '#503424',
  borderOrange: '#df843f',
  iconOrange: '#ff9e55',
  textOrange: '#ffb37e',
  backgroundYellow: '#453a1c',
  borderYellow: '#c29900',
  iconYellow: '#e2b623',
  textYellow: '#eec448',
  backgroundGreen: '#2b422b',
  borderGreen: '#6ab26b',
  iconGreen: '#90ca90',
  textGreen: '#90ca90',
  backgroundTeal: '#28413c',
  borderTeal: '#4fb1a0',
  iconTeal: '#81c9bb',
  textTeal: '#90d7c8',
  backgroundCyan: '#274046',
  borderCyan: '#49adc4',
  iconCyan: '#71c7dd',
  textCyan: '#85d5e9',
  backgroundBlue: '#253c5a',
  borderBlue: '#5aa0f8',
  iconBlue: '#88bcff',
  textBlue: '#a1caff',
  backgroundPurple: '#4a2f51',
  borderPurple: '#d885eb',
  iconPurple: '#e496f6',
  textPurple: '#eaacf8',
  backgroundPink: '#572b3d',
  borderPink: '#fc78b1',
  iconPink: '#fd92bd',
  textPink: '#ffa9ca',
  backgroundGray: '#303030',
  borderGray: '#262626',
  iconGray: '#9e9e9e',
  textGray: '#d4d4d4'
};

export type ThemeColors = Record<keyof typeof lightColors, string>;

// Astryx --spacing-N: N * 4px
export const spacing = {
  0: 0, 0.5: 2, 1: 4, 1.5: 6, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24,
  7: 28, 8: 32, 9: 36, 10: 40, 11: 44, 12: 48,
} as const;

export const radius = {
  none: 0,
  inner: 6,
  element: 10,
  container: 12,
  page: 28,
  full: 9999,
} as const;

// Element heights (buttons, inputs). Raise to 44 for primary touch targets.
export const size = { elementSm: 28, elementMd: 32, elementLg: 36, touchMin: 44 } as const;

// Mobile scale from the theme's touch adaptation: base 16, ratio 1.1736.
export const fontSize = {
  xs: 12,
  sm: 14,
  base: 16,
  lg: 19,
  xl: 22,
  '2xl': 26,
  '3xl': 30,
  '4xl': 36,
  '5xl': 42
} as const;

export const fontWeight = { normal: '400', medium: '500', semibold: '600', bold: '700' } as const;

// Figtree: load with @expo-google-fonts/figtree (Figtree_400Regular ... Figtree_700Bold).
export const fontFamily = {
  regular: 'Figtree_400Regular',
  medium: 'Figtree_500Medium',
  semibold: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
} as const;

// Motion (ms): fast-min 95, fast 125, fast-max 165, medium-min 225, medium 300, medium-max 400, slow 700.
export const motion = { fastMin: 95, fast: 125, fastMax: 165, mediumMin: 225, medium: 300, mediumMax: 400, slow: 700 } as const;

// Shadows: RN approximations of --shadow-low/med/high (light mode).
export const shadow = {
  low: { shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  med: { shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 4 },
  high: { shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 8 },
} as const;

export const themes = { light: lightColors as ThemeColors, dark: darkColors };

// ---------------------------------------------------------------------------
// Hella Sound brand layer (2026-11-26): «ксерокс-зин». Toner black, paper white and ONE signal red.
// No neon, no colored shadows; grain only on the mask itself. Stems keep their old colors.
// Concept: https://claude.ai/artifact/6NZJwbNPP2eepsXFHByVXN
// ---------------------------------------------------------------------------

/** The dark palette as it is, for what stays black in both themes: covers, records, pictures to share. */
export const night = {
  backgroundBody: '#0A0A0A', // toner black
  backgroundSheet: '#111111',
  panel: '#141414',          // cards, tiles, wave lanes
  panelRaised: '#1C1C1C',
  glass: 'rgba(237,235,230,0.06)',      // see-through panels, chips, rows: never an opaque grey
  glassEdge: 'rgba(237,235,230,0.16)',  // their thin edge
  textPrimary: '#EDEBE6',    // paper
  textStrong: '#F7F5F0',
  textSecondary: '#9B9890',
  textMuted: '#827F78',     // still 4.5:1 on ink
  hairline: '#EDEBE61A',     // separators between rows
  outline: '#EDEBE638',      // outlined buttons, icon buttons
  // Primary action = paper pill with black text.
  primary: '#EDEBE6',
  onPrimary: '#0A0A0A',
  // Red only means «recording» or «danger» (delete, error) since 2026-12-25 (user: two colours).
  // Everything else is ink and paper. The logo keeps its own red: brandRed.
  red: '#E3262B',
  onRed: '#EDEBE6',
  // Platter
  vinylBase: '#121212',
  vinylGroove: '#1A1A1A',
  vinylOff: '#262626',
} as const;

type Palette = Record<keyof typeof night, string>;

/** The light theme (user, 2026-12-25): the same two colours turned over, ink on warm paper. */
const day: Palette = {
  backgroundBody: '#F4F2ED',
  backgroundSheet: '#F7F5F1',
  panel: '#E9E6DF',
  panelRaised: '#DFDCD4',
  glass: 'rgba(255,255,255,0.5)',
  glassEdge: 'rgba(10,10,10,0.1)',
  textPrimary: '#141312',
  textStrong: '#0A0A0A',
  textSecondary: '#55524C',
  textMuted: '#625F59',
  hairline: '#0A0A0A1A',
  outline: '#0A0A0A33',
  primary: '#0A0A0A',
  onPrimary: '#F7F5F0',
  red: '#C81E23',
  onRed: '#FFFFFF',
  // Records stay black.
  vinylBase: night.vinylBase,
  vinylGroove: night.vinylGroove,
  vinylOff: night.vinylOff,
};

export const backgrounds = { light: day.backgroundBody, dark: night.backgroundBody } as const;

export const studio: Palette = themed(() => ({ ...(isLight() ? day : night) }));

/** The logo's red (mask lattice dot, S of the wordmark, app icon). Nothing else uses it. */
export const brandRed = '#E3262B';

// Stems (2026-12-25, user: «2 цвета, без жёлтых, красных, синих»): shades of paper, lightest for
// the voice. Lanes are told apart by their names, not by colour.
export const nightStem = {
  vocals: '#F7F5F0',
  drums: '#CFCCC5',
  bass: '#ABA8A1',
  other: '#88857F',
} as const;

/** On paper the same steps in ink, darkest for the voice. */
export const stem: Record<keyof typeof nightStem, string> = themed(() =>
  isLight() ? { vocals: '#0A0A0A', drums: '#35332F', bass: '#55524C', other: '#706D66' } : { ...nightStem },
);

// Fonts: npx expo install @expo-google-fonts/oswald @expo-google-fonts/manrope @expo-google-fonts/jetbrains-mono
export const brandFont = {
  display: 'Oswald_500Medium',     // tabs, buttons: UPPERCASE, letterSpacing 1.5-2
  heading: 'Oswald_700Bold',       // screen titles and the wordmark (zine posters)
  headingSemi: 'Oswald_600SemiBold',
  regular: 'Manrope_500Medium',
  semibold: 'Manrope_600SemiBold',
  mono: 'Manrope_600SemiBold', // BPM, key, time: clean sans with tabular digits (user asked, 2026-11-09)
  numeric: 'Manrope_700Bold', // big times and values
} as const;

/**
 * Text faces (2026-12-24, user: «шрифт как у Apple»). No fontFamily: the system face is used, SF Pro
 * on iPhone and Roboto on Android (Apple does not license SF for Android). Weight carries the
 * hierarchy: heavy for headings like the reference, regular for body. Spread into a style:
 * `{ ...font.heading, fontSize: 28 }`. brandFont (Oswald/Manrope) stays only for the HELLA SOUND
 * wordmark, which is part of the logo and must not change, and for old code until it is migrated
 * (scripts/system-font.py does that).
 */
export const font = {
  display: { fontWeight: '600' },
  heading: { fontWeight: '800' },
  headingSemi: { fontWeight: '700' },
  regular: { fontWeight: '400' },
  medium: { fontWeight: '500' },
  semibold: { fontWeight: '600' },
  bold: { fontWeight: '700' },
  heavy: { fontWeight: '800' },
  mono: { fontWeight: '600' },
  numeric: { fontWeight: '700' },
} as const;

/**
 * The bottom panels (tab bar, mini-player, tools): dark glass since 2026-12-25 (user: glass like Apple
 * Music, more of it on the recording screen); before that they were paper-white. The glass itself is
 * components/LiquidGlass.tsx, these are the colours of what lies on it.
 */
const nightDock = {
  card: 'rgba(237,235,230,0.09)',
  highlight: 'rgba(237,235,230,0.16)',
  hairline: 'rgba(237,235,230,0.16)',
  /** The filled button and what is written on it. */
  ink: '#F7F5F0',
  onInk: '#0A0A0A',
  textPrimary: '#F7F5F0',
  textSecondary: '#C3C0B8',
} as const;

export const dock: Record<keyof typeof nightDock, string> = themed(() =>
  isLight()
    ? {
        card: 'rgba(255,255,255,0.5)',
        highlight: 'rgba(10,10,10,0.08)',
        hairline: 'rgba(10,10,10,0.1)',
        ink: '#0A0A0A',
        onInk: '#F7F5F0',
        textPrimary: '#0A0A0A',
        textSecondary: '#55524C',
      }
    : { ...nightDock },
);

export const brandRadius = { icon: 9999, sheet: 28, full: 9999 } as const;

export const brandType = {
  display: { fontSize: 38, lineHeight: 42 },  // Oswald, uppercase
  title: { fontSize: 30, lineHeight: 34 },    // Oswald, uppercase
  tab: { fontSize: 14, letterSpacing: 0 },
  body: { fontSize: 15, lineHeight: 21 },
  caption: { fontSize: 13, lineHeight: 18 },
  label: { fontSize: 13, letterSpacing: 0 },  // semibold, sentence case, textSecondary
} as const;

// Motion. While playing, the whole record spins at 33 1/3 rpm (1.8 s per turn); the sheen stays still.
// The glow behind it reacts per stem. In the app drive it from each stem's live level (we have the stems),
// in the mockups it is faked at 92 BPM: drums kick every beat, bass every 2 beats, other on 8ths, vocals swell.
// A thin ring ripples out on each kick. Idle: slow 30 s spin and a 7 s breathing glow. All off with Reduce Motion.
export const brandMotion = {
  spinPlayMs: 1800,
  spinIdleMs: 30000,
  glowBreatheMs: 7000,
  kickScale: 1.26,      // drums glow peak scale on a hit
  bassScale: 1.2,
  otherScale: 1.1,
  vocalSwellScale: 1.16,
  rippleScale: 1.6,     // ring around the record on each kick
} as const;
