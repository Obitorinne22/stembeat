// The screen takes the cover's colour, like the home screen: the cover blurred under a dark veil, or
// the track's own dark colour when it has no cover. See-through panels need something behind them,
// else they turn into flat grey boxes (user, 2026-12-25).
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';

import { artColor } from '@/lib/artColor';

export function Backdrop({ uri, seed }: { uri: string | null | undefined; seed: string }) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {uri ? (
        <Image source={{ uri }} blurRadius={60} contentFit="cover" transition={450} style={[StyleSheet.absoluteFill, { opacity: 0.75 }]} />
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: artColor(seed).glow, opacity: 0.8 }]} />
      )}
      <LinearGradient
        colors={['rgba(10,10,10,0.35)', 'rgba(10,10,10,0.6)', 'rgba(10,10,10,0.94)']}
        locations={[0, 0.45, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}
