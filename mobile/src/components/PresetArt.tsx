// Art for the «Что сделать с треком» cards. Hella Sound (2026-11-26): the same shapes, now printed
// like a xerox zine: a solid shape in the card's stem color, a misregistered halftone copy over it
// with a paper outline, no neon echo trail. The icon inside says what stays in the track.
import { AudioLines, Drum, MicVocal, SlidersVertical, type LucideIcon } from 'lucide-react-native';
import { useId } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Defs, G, Path, Rect } from 'react-native-svg';

import { studio } from '@/theme';
import { HalftoneDefs } from './Halftone';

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

export function PresetArt({ kind, color, width, height, scale = 1, right }: Props) {
  const { Icon, shape } = SPECS[kind];
  const pid = `p${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const step = right ? [-4, 10] : SPECS[kind].step;
  const cx = step[0] < 0 ? width - 58 * scale : 58 * scale;
  const cy = 54 * scale + (right ? 0 : 18 * scale);
  const icon = 40 * scale;
  // The solid copy sits a few points off, like a second pass through the copier.
  const off = 7 * scale;
  return (
    <View pointerEvents="none" style={{ width, height }}>
      <Svg width={width} height={height}>
        <Defs>
          <HalftoneDefs id={pid} kind="ink" tint={color} scale={Math.max(0.8, scale)} />
        </Defs>
        <G transform={`translate(${cx + off} ${cy + off}) scale(${scale})`}>{shape({ fill: color, stroke: color })}</G>
        <G transform={`translate(${cx} ${cy}) scale(${scale})`}>
          {shape({ fill: `url(#${pid})`, stroke: studio.textPrimary })}
        </G>
      </Svg>
      <View style={{ position: 'absolute', left: cx - icon / 2, top: cy - icon / 2 }}>
        <Icon size={icon} color={studio.textPrimary} strokeWidth={2} />
      </View>
    </View>
  );
}
