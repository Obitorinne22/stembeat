// Art for the «Что сделать с треком» cards, like SoundCloud's genre cards (the look the user picked on
// 2026-11-10 and asked to bring back on 2026-11-28): a solid shape in the card's stem color with a
// trail of outlined copies running off the card. Kept xerox-zine: the shape is printed through a
// halftone screen (toner dots over the color) and the icon is in toner black.
import { AudioLines, Drum, MicVocal, SlidersVertical, type LucideIcon } from 'lucide-react-native';
import { useId } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Defs, G, Path, Pattern, Rect } from 'react-native-svg';

import { studio } from '@/theme';

export type ArtKind = 'beat' | 'minus' | 'acapella' | 'nodrums';

export const CARD_BG = studio.panel;

type Spec = {
  Icon: LucideIcon;
  /** Step between the copies of the shape. */
  step: [number, number];
  shape: (p: { fill: string; stroke: string }) => React.ReactNode;
};

// All shapes are drawn around 0,0 and fit a 100×100 box.
const two = (() => {
  const r = 34;
  const d = 22;
  const h = Math.sqrt(r * r - d * d);
  return `M0 ${-h} A${r} ${r} 0 1 0 0 ${h} A${r} ${r} 0 1 0 0 ${-h} Z`;
})();

const SPECS: Record<ArtKind, Spec> = {
  beat: {
    Icon: Drum,
    step: [-9, 8],
    shape: (p) => <Circle r={46} strokeWidth={1.5} {...p} />,
  },
  minus: {
    Icon: AudioLines,
    step: [9, 8],
    shape: (p) => <Path d={two} strokeWidth={1.5} transform="scale(1.15)" {...p} />,
  },
  acapella: {
    Icon: MicVocal,
    step: [-9, 8],
    shape: (p) => <Rect x={-36} y={-48} width={72} height={96} rx={36} strokeWidth={1.5} {...p} />,
  },
  nodrums: {
    Icon: SlidersVertical,
    step: [9, 8],
    shape: (p) => <Rect x={-40} y={-40} width={80} height={80} rx={22} strokeWidth={1.5} transform="rotate(45)" {...p} />,
  },
};

type Props = {
  kind: ArtKind;
  color: string;
  width: number;
  height: number;
  scale?: number;
  echoes?: number;
  /** Keep the solid shape at the right edge (short cards, where the text is on the left). */
  right?: boolean;
};

export function PresetArt({ kind, color, width, height, scale = 1, echoes = 8, right }: Props) {
  const { Icon, shape } = SPECS[kind];
  const pid = `p${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  // On short cards the trail runs steeply down so it stays clear of the text.
  const step = right ? [-4, 10] : SPECS[kind].step;
  // The solid shape sits toward the side its trail runs away from.
  const cx = step[0] < 0 ? width - 58 * scale : 58 * scale;
  const cy = 54 * scale + (right ? 0 : 24 * scale);
  const icon = 44 * scale;
  return (
    <View pointerEvents="none" style={{ width, height }}>
      <Svg width={width} height={height}>
        <Defs>
          <Pattern id={pid} width={4} height={4} patternUnits="userSpaceOnUse">
            <Circle cx={2} cy={2} r={0.9} fill={studio.backgroundBody} />
          </Pattern>
        </Defs>
        {Array.from({ length: echoes }, (_, k) => {
          const i = echoes - k;
          return (
            <G key={i} transform={`translate(${cx + step[0] * i * scale} ${cy + step[1] * i * scale}) scale(${scale})`}>
              {shape({ fill: CARD_BG, stroke: color })}
            </G>
          );
        })}
        <G transform={`translate(${cx} ${cy}) scale(${scale})`}>{shape({ fill: color, stroke: color })}</G>
        {/* Xerox: a fine toner screen of dots over the color. */}
        <G transform={`translate(${cx} ${cy}) scale(${scale})`} opacity={0.35}>
          {shape({ fill: `url(#${pid})`, stroke: 'none' })}
        </G>
      </Svg>
      <View style={{ position: 'absolute', left: cx - icon / 2, top: cy - icon / 2 }}>
        <Icon size={icon} color={studio.backgroundBody} strokeWidth={1.9} />
      </View>
    </View>
  );
}
