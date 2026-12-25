// Xerox halftone fills from the Hella Sound zine: used for placeholder covers, tiles and goal art
// instead of gradients and glow. Pure SVG patterns, so they stay crisp at any size.
import { memo, useId } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, Path, Pattern, Rect } from 'react-native-svg';

import { night as studio } from '@/theme';

/** ht1 red + paper dots, ht2 diagonal paper stripes, ht3 grey with fine dots, ht4 paper with ink dots. */
export type HalftoneKind = 'red' | 'stripes' | 'grey' | 'paper' | 'ink';

// No red covers any more (2026-12-25, two colours): ink and paper halftones only.
export const HALFTONES: HalftoneKind[] = ['stripes', 'grey', 'paper', 'ink'];

/** A stable halftone for an id (covers of tracks and posts without a picture). */
export function halftoneFor(seed: string): HalftoneKind {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return HALFTONES[h % HALFTONES.length];
}

export function HalftoneDefs({ id, kind, tint, scale = 1 }: { id: string; kind: HalftoneKind; tint?: string; scale?: number }) {
  const P = studio.textPrimary;
  const INK = studio.backgroundBody;
  const s = scale;
  switch (kind) {
    case 'red':
      return (
        <Pattern id={id} width={5 * s} height={5 * s} patternUnits="userSpaceOnUse">
          <Rect width={5 * s} height={5 * s} fill={tint ?? studio.red} />
          <Circle cx={2.5 * s} cy={2.5 * s} r={1.3 * s} fill={P} />
        </Pattern>
      );
    case 'stripes':
      return (
        <Pattern id={id} width={6 * s} height={6 * s} patternUnits="userSpaceOnUse">
          <Rect width={6 * s} height={6 * s} fill={INK} />
          <Path d={`M0,${6 * s} L${6 * s},0 M${-1.5 * s},${1.5 * s} L${1.5 * s},${-1.5 * s} M${4.5 * s},${7.5 * s} L${7.5 * s},${4.5 * s}`} stroke={tint ?? P} strokeWidth={2.1 * s} />
        </Pattern>
      );
    case 'grey':
      return (
        <Pattern id={id} width={4 * s} height={4 * s} patternUnits="userSpaceOnUse">
          <Rect width={4 * s} height={4 * s} fill={tint ?? '#3a3a3a'} />
          <Circle cx={2 * s} cy={2 * s} r={1.1 * s} fill={P} opacity={0.8} />
        </Pattern>
      );
    case 'paper':
      return (
        <Pattern id={id} width={6 * s} height={6 * s} patternUnits="userSpaceOnUse">
          <Rect width={6 * s} height={6 * s} fill={P} />
          <Circle cx={3 * s} cy={3 * s} r={1.6 * s} fill={INK} />
        </Pattern>
      );
    case 'ink':
    default:
      return (
        <Pattern id={id} width={5 * s} height={5 * s} patternUnits="userSpaceOnUse">
          <Rect width={5 * s} height={5 * s} fill={INK} />
          <Circle cx={2.5 * s} cy={2.5 * s} r={1.1 * s} fill={tint ?? P} />
        </Pattern>
      );
  }
}

/** A box filled with one halftone. Children sit on top. */
export const Halftone = memo(function Halftone({
  kind,
  width,
  height,
  tint,
  scale = 1,
  style,
  children,
}: {
  kind: HalftoneKind;
  width: number | `${number}%`;
  height: number | `${number}%`;
  tint?: string;
  scale?: number;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}) {
  const id = `h${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <View style={[{ width, height, overflow: 'hidden' }, style]}>
      <Svg width="100%" height="100%" style={{ position: 'absolute' }}>
        <Defs>
          <HalftoneDefs id={id} kind={kind} tint={tint} scale={scale} />
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
      {children}
    </View>
  );
});
