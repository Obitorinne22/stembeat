// A track's cover as a rounded square thumb (22 at most, like the cards), like an album cover (user, 2026-11-28, first «сделать круглым»,
// then «сделай обложки квадратные»). The mini-player keeps a round disc (`round`, user 2026-11-28:
// «на плеере должно быть круглым»). With a picture: the picture. Without one: a xerox halftone square
// with a round «?» badge, in place of the old vinyl record.
import { Image } from 'expo-image';
import { memo } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { studio, font } from '@/theme';
import { DotMask } from './DotMask';
import { Halftone, halftoneFor } from './Halftone';
import { tr } from '@/lib/i18n';

export const CoverDisc = memo(function CoverDisc({
  size = 44,
  uri,
  seed,
  round,
  style,
}: {
  size?: number;
  uri?: string | null;
  /** Picks the halftone (stable per track or post). */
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
        <DotMask width={size} height={size} playing={false} />
      </View>
    );
  }
  const badge = Math.round(size * 0.5);
  return (
    <Halftone
      kind={halftoneFor(seed)}
      width={size}
      height={size}
      scale={Math.max(1, size / 60)}
      style={[styles.base, ring, styles.center, style]}
    >
      <View style={[styles.center, { width: badge, height: badge, borderRadius: badge / 2, backgroundColor: studio.backgroundBody }]}>
        <Text
          accessibilityLabel={tr('Без обложки')}
          style={{ ...font.heavy, fontSize: badge * 0.68, lineHeight: badge * 0.86, color: studio.textPrimary }}
        >
          ?
        </Text>
      </View>
    </Halftone>
  );
});

const styles = StyleSheet.create({
  base: { overflow: 'hidden' },
  center: { alignItems: 'center', justifyContent: 'center' },
});
