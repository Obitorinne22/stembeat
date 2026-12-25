// Frosted-glass surface for buttons, islands, the mini-player and cards: blur of what is behind, a faint
// tint, a light top sheen and an edge that is brighter on top (light catching the rim).
// Hella Sound (2026-11-26): no neon. `glow` now means a plain paper outline (a zine frame), with no
// colored halo or shadow; the islands keep their cool grey glass as before.
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useId, useState, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient as SvgGradient, Rect, Stop } from 'react-native-svg';

import { studio, themed, isLight, night, veil } from '@/theme';
import { LIQUID, LiquidGlass } from './LiquidGlass';

export const glass = themed(() => ({
  // Cards and chips: clear glass, hardly a tint (user, 2026-12-25: the grey panels hit the eyes).
  fill: studio.glass,
  // Islands and pills: a dark smoky tint, not grey (user, 2026-11-09: «цвет островков серый»).
  fillStrong: 'rgba(14,14,14,0.66)',
  // Menu islands (tab bar, mini-player, track tools): grey again as at first, in a cooler shade
  // (user, 2026-11-10: «островки в сером цвете как раньше, только оттенок поменяй»).
  fillIsland: 'rgba(168,184,222,0.17)',
  fillDark: 'rgba(10,10,10,0.6)',
  // Track tools panel and the tab bar: a shade of black instead of the blue-grey island (user, 2026-11-28).
  fillInk: 'rgba(7,7,7,0.92)',
  border: 'rgba(237,235,230,0.16)',
  borderStrong: 'rgba(237,235,230,0.3)',
  ...(isLight() && {
    fillStrong: 'rgba(255,255,255,0.66)',
    fillDark: 'rgba(255,255,255,0.6)',
    fillInk: 'rgba(255,255,255,0.86)',
    border: 'rgba(10,10,10,0.1)',
    borderStrong: 'rgba(10,10,10,0.2)',
  }),
}));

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
  ink,
  island,
  glow,
  intensity = 30,
}: {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  strong?: boolean;
  dark?: boolean;
  ink?: boolean;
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

  const clear = !strong && !dark && !ink && !island;
  // The island is only on the DJ console, dark in both themes.
  const day = isLight() && !island;
  const rim = day ? '#0A0A0A' : '#FFFFFF';
  const edge = 1;
  const r = Math.max(0, Math.min(radius, box.h / 2, box.w / 2) - edge / 2);

  return (
    <View
      style={[
        outer as ViewStyle,
        glow && !island && { backgroundColor: veil(0.35) },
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
        {/* Clear cards lie on a dark, already blurred backdrop: a dark blur over it only made them grey. */}
        {clear ? (LIQUID ? <LiquidGlass light radius={radius} style={StyleSheet.absoluteFill} /> : null) : <BlurView intensity={intensity} tint={day ? 'light' : 'dark'} style={StyleSheet.absoluteFill} />}
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: clear && LIQUID ? 'transparent' : ink ? glass.fillInk : dark ? glass.fillDark : island ? glass.fillIsland : strong ? glass.fillStrong : glass.fill,
            },
          ]}
        />
        {/* Sheen: light falls on the top half of the glass. */}
        <LinearGradient
          pointerEvents="none"
          colors={[`rgba(255,255,255,${day ? 0.4 : clear ? 0.11 : 0.06})`, 'rgba(255,255,255,0)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 0.6 }}
          style={StyleSheet.absoluteFill}
        />
        {box.w > 0 && (
          <Svg pointerEvents="none" width={box.w} height={box.h} style={StyleSheet.absoluteFill}>
            <Defs>
              <SvgGradient id={`${gid}e`} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={rim} stopOpacity={day ? 0.08 : strong ? 0.5 : 0.36} />
                <Stop offset="0.5" stopColor={rim} stopOpacity={0.1} />
                <Stop offset="1" stopColor={rim} stopOpacity={day ? 0.16 : 0.2} />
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
                stroke={island ? night.textPrimary : studio.textPrimary}
                strokeOpacity={island ? 0.5 : 0.9}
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
