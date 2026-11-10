// Frosted-glass surface for buttons, islands, the mini-player and cards: blur of what is behind, a faint
// tint, a light top sheen and an edge that is brighter on top (light catching the rim).
// `glow` adds a very soft halo in the stem colors around the outline, like the record's glow
// (user asked, 2026-11-09: «небольшое свечение по контуру, совсем небольшое, как от винила»).
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useId, useState, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient as SvgGradient, Rect, Stop } from 'react-native-svg';

import { stem } from '@/theme';

export const glass = {
  // Cards and chips: a cool grey (user, 2026-11-09: dark glass on every card is too much).
  fill: 'rgba(196,210,238,0.09)',
  // Islands and pills: a dark smoky tint, not grey (user, 2026-11-09: «цвет островков серый»).
  fillStrong: 'rgba(14,14,20,0.58)',
  // Menu islands (tab bar, mini-player, track tools): grey again as at first, in a cooler shade
  // (user, 2026-11-10: «островки в сером цвете как раньше, только оттенок поменяй»).
  fillIsland: 'rgba(168,184,222,0.17)',
  fillDark: 'rgba(10,10,14,0.55)',
  border: 'rgba(255,255,255,0.16)',
  borderStrong: 'rgba(255,255,255,0.28)',
} as const;

// Style keys that shape the content inside the glass; everything else (size, margins, flex) stays on
// the outer view so the glow is not clipped.
const INNER_KEYS = new Set([
  'padding',
  'paddingHorizontal',
  'paddingVertical',
  'paddingTop',
  'paddingBottom',
  'paddingLeft',
  'paddingRight',
  'flexDirection',
  'alignItems',
  'justifyContent',
  'flexWrap',
  'gap',
  'rowGap',
  'columnGap',
]);

export function Glass({
  children,
  style,
  strong,
  dark,
  island,
  glow,
  intensity = 30,
}: {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  strong?: boolean;
  dark?: boolean;
  island?: boolean;
  glow?: boolean;
  intensity?: number;
}) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const gid = `g${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const flat = (StyleSheet.flatten(style) ?? {}) as Record<string, unknown>;
  const radius = typeof flat.borderRadius === 'number' ? flat.borderRadius : 0;
  const outer: Record<string, unknown> = {};
  const inner: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(flat)) (INNER_KEYS.has(k) ? inner : outer)[k] = v;

  const edge = 1;
  const r = Math.max(0, Math.min(radius, box.h / 2, box.w / 2) - edge / 2);

  return (
    <View
      style={[
        outer as ViewStyle,
        glow && {
          shadowColor: stem.bass,
          shadowOpacity: 0.32,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 0 },
          backgroundColor: island ? 'rgba(12,12,16,0.12)' : 'rgba(12,12,16,0.35)',
        },
      ]}
    >
      <View
        onLayout={(e) =>
          setBox({
            w: e.nativeEvent.layout.width,
            h: e.nativeEvent.layout.height,
          })
        }
        style={[{ flexGrow: 1, overflow: 'hidden', borderRadius: radius }, inner as ViewStyle]}
      >
        <BlurView intensity={intensity} tint="dark" style={StyleSheet.absoluteFill} />
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: dark ? glass.fillDark : island ? glass.fillIsland : strong ? glass.fillStrong : glass.fill,
            },
          ]}
        />
        {/* Sheen: light falls on the top half of the glass. */}
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(255,255,255,0.10)', 'rgba(255,255,255,0)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 0.6 }}
          style={StyleSheet.absoluteFill}
        />
        {box.w > 0 && (
          <Svg pointerEvents="none" width={box.w} height={box.h} style={StyleSheet.absoluteFill}>
            <Defs>
              <SvgGradient id={`${gid}e`} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#FFFFFF" stopOpacity={strong ? 0.5 : 0.36} />
                <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={0.1} />
                <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0.2} />
              </SvgGradient>
              <SvgGradient id={`${gid}c`} x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor={stem.vocals} />
                <Stop offset="0.35" stopColor={stem.drums} />
                <Stop offset="0.7" stopColor={stem.bass} />
                <Stop offset="1" stopColor={stem.other} />
              </SvgGradient>
            </Defs>
            {glow && (
              <Rect
                x={edge / 2}
                y={edge / 2}
                width={box.w - edge}
                height={box.h - edge}
                rx={r}
                fill="none"
                stroke={`url(#${gid}c)`}
                strokeOpacity={0.42}
                strokeWidth={edge * 2}
              />
            )}
            <Rect
              x={edge / 2}
              y={edge / 2}
              width={box.w - edge}
              height={box.h - edge}
              rx={r}
              fill="none"
              stroke={`url(#${gid}e)`}
              strokeWidth={edge}
            />
          </Svg>
        )}
        {children}
      </View>
    </View>
  );
}
