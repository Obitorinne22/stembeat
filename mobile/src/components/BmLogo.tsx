// The bess music «bm» monogram and «bess music» wordmark, drawn from lib/bmLogo.ts. The b and the word
// follow the light or dark theme (ink / white); the m stays coral in both.
import { memo } from 'react';
import { StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';

import { APP_NAME } from '@/lib/brand';
import {
  BM_B_BOWL,
  BM_B_STEM,
  BM_BOX,
  BM_CORAL,
  BM_INK,
  BM_M_ARCH_1,
  BM_M_ARCH_2,
  BM_STROKE,
  BM_WHITE,
  WORD_BOX,
  WORD_DOT,
  WORD_PATHS,
} from '@/lib/bmLogo';
import { isLight } from '@/theme';

/** The b's colour in the theme on screen. Read while drawing (the theme swaps colours in place). */
export const bmInk = () => (isLight() ? BM_INK : BM_WHITE);

export const bmHeight = (width: number) => (width * BM_BOX.h) / BM_BOX.w;
export const BM_VIEWBOX = `${BM_BOX.x} ${BM_BOX.y} ${BM_BOX.w} ${BM_BOX.h}`;

export const strokeProps = {
  fill: 'none',
  strokeWidth: BM_STROKE,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

type MarkProps = {
  width: number;
  /** The b's colour, for a background that is the same in both themes; else it follows the theme. */
  color?: string;
  style?: StyleProp<ViewStyle>;
  // Props of the old mask logo, still passed by some screens; the monogram has no use for them.
  cable?: boolean;
  live?: boolean;
  bpm?: number | null;
  levels?: number[];
  wave?: number[];
  grain?: boolean;
  accent?: string;
};

export const BmMark = memo(function BmMark({ width, color, style }: MarkProps) {
  const b = color ?? bmInk();
  return (
    <View style={style} accessible accessibilityRole="image" accessibilityLabel={APP_NAME} pointerEvents="none">
      <Svg width={width} height={bmHeight(width)} viewBox={BM_VIEWBOX}>
        <G stroke={BM_CORAL} {...strokeProps}>
          <Path d={BM_M_ARCH_1} />
          <Path d={BM_M_ARCH_2} />
        </G>
        <G stroke={b} {...strokeProps}>
          <Path d={BM_B_STEM} />
          <Path d={BM_B_BOWL} />
        </G>
      </Svg>
    </View>
  );
});

/** Wordmark height for a given `size` (kept from the old text wordmark, where it was the font size). */
export const wordHeight = (size: number) => Math.round(size * 1.05);
export const wordWidth = (size: number) => (wordHeight(size) * WORD_BOX.w) / WORD_BOX.h;

export function BmWordmark({ size = 22, style }: { size?: number; style?: StyleProp<TextStyle> }) {
  const flat = StyleSheet.flatten(style) ?? {};
  const color = typeof flat.color === 'string' ? flat.color : bmInk();
  const h = wordHeight(size);
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={APP_NAME} pointerEvents="none" style={{ opacity: flat.opacity ?? 1 }}>
      <Svg width={wordWidth(size)} height={h} viewBox={`${WORD_BOX.x} ${WORD_BOX.y} ${WORD_BOX.w} ${WORD_BOX.h}`}>
        <G stroke={color} {...strokeProps}>
          {WORD_PATHS.map((d) => (
            <Path key={d} d={d} />
          ))}
        </G>
        <Circle cx={WORD_DOT.cx} cy={WORD_DOT.cy} r={WORD_DOT.r} fill={color} />
      </Svg>
    </View>
  );
}
