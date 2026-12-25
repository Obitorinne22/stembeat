// A track's cover as a rounded square thumb (22 at most, like the cards), like an album cover (user, 2026-11-28, first «сделать круглым»,
// then «сделай обложки квадратные»). The mini-player keeps a round disc (`round`, user 2026-11-28:
// «на плеере должно быть круглым»). With a picture: the picture. Without one: our
// logo on the track's own dark colour (user, 2026-12-25).
import { Image } from 'expo-image';
import { memo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { DotMask } from './DotMask';
import { LogoCover } from './LogoCover';

export const CoverDisc = memo(function CoverDisc({
  size = 44,
  uri,
  seed,
  round,
  style,
}: {
  size?: number;
  uri?: string | null;
  /** Picks the colour behind the logo (stable per track or post). */
  seed: string;
  /** Round disc instead of a square (mini-player). */
  round?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const ring = { width: size, height: size, borderRadius: round ? size / 2 : Math.min(22, Math.round(size * 0.24)) };
  if (uri) {
    return <Image source={{ uri }} style={[styles.base, ring, style as object]} contentFit="cover" transition={200} />;
  }
  // Big empty covers are the logo made of dots, cut by the same rounded square, as in the player.
  if (size >= 120) {
    return (
      <View style={[styles.base, ring, style]}>
        <DotMask width={size} height={size} seed={seed} playing={false} />
      </View>
    );
  }
  return <LogoCover seed={seed} size={size} radius={ring.borderRadius} style={style} />;
});

const styles = StyleSheet.create({
  base: { overflow: 'hidden' },
});
