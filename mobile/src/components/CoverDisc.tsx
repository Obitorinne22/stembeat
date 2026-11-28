// A track's picture in lists and the mini-player: its cover, or a xerox halftone with a question
// mark, always round (user asked, 2026-11-28: «значки … должны быть везде круглые»).
import { Image } from 'expo-image';
import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { studio } from '@/theme';
import { Halftone, halftoneFor } from './Halftone';

export const CoverDisc = memo(function CoverDisc({ uri, seed, size = 44 }: { uri?: string | null; seed: string; size?: number }) {
  const round = { width: size, height: size, borderRadius: size / 2 };
  if (uri) return <Image source={{ uri }} style={[styles.ring, round]} contentFit="cover" transition={200} />;
  const badge = Math.round(size * 0.5);
  return (
    <Halftone kind={halftoneFor(seed)} width={size} height={size} style={[styles.ring, round, styles.center]}>
      <View style={[styles.badge, { width: badge, height: badge, borderRadius: badge / 2 }]}>
        <Text style={[styles.q, { fontSize: badge * 0.68, lineHeight: badge * 0.86 }]}>?</Text>
      </View>
    </Halftone>
  );
});

const styles = StyleSheet.create({
  ring: { borderWidth: 1.5, borderColor: studio.textPrimary, overflow: 'hidden' },
  center: { alignItems: 'center', justifyContent: 'center' },
  badge: { backgroundColor: studio.backgroundBody, alignItems: 'center', justifyContent: 'center' },
  q: { fontFamily: 'Oswald_700Bold', color: studio.textPrimary },
});
