// The screen takes the cover's colour, like the home screen: the cover blurred under a dark veil, or
// the track's own dark colour when it has no cover. Glass shows only over something: on plain black
// the panels of the recording screen were invisible (user asked twice, 2026-12-25). So the colour
// goes on to the bottom of the screen, with two soft lights in it that shine through the panels.
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { artColor } from '@/lib/artColor';
import { studio } from '@/theme';

export function Backdrop({ uri, seed }: { uri: string | null | undefined; seed: string }) {
  const id = `b${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const light = uri ? studio.textStrong : artColor(seed).light;
  const power = uri ? 0.14 : 0.42;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {uri ? (
        <Image source={{ uri }} blurRadius={60} contentFit="cover" transition={450} style={[StyleSheet.absoluteFill, { opacity: 0.8 }]} />
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: artColor(seed).glow, opacity: 0.8 }]} />
      )}
      <LinearGradient
        colors={['rgba(10,10,10,0.35)', 'rgba(10,10,10,0.55)', 'rgba(10,10,10,0.72)']}
        locations={[0, 0.45, 1]}
        style={StyleSheet.absoluteFill}
      />
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <RadialGradient id={`${id}a`} cx="0.08" cy="0.62" rx="0.75" ry="0.3">
            <Stop offset="0" stopColor={light} stopOpacity={power} />
            <Stop offset="1" stopColor={light} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id={`${id}b`} cx="0.95" cy="0.93" rx="0.8" ry="0.26">
            <Stop offset="0" stopColor={light} stopOpacity={power} />
            <Stop offset="1" stopColor={light} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id}a)`} />
        <Rect width="100%" height="100%" fill={`url(#${id}b)`} />
      </Svg>
    </View>
  );
}
