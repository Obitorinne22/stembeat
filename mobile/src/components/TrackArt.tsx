// Track art from the Hella Sound concept (replaces the big record on the track screen): a paper
// frame with the cover, or without one an ink halftone with the big mask whose mouth EQ jumps to the
// beat while the track plays, a red band over the chin and a BPM tape sticker.
import { Image } from 'expo-image';
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { studio } from '@/theme';
import { Halftone } from './Halftone';
import { Mask } from './Mask';
import { Tape } from './ui';

export const TrackArt = memo(function TrackArt({
  width,
  height,
  cover,
  playing,
  bpm,
}: {
  width: number;
  height: number;
  cover?: string | null;
  playing: boolean;
  bpm?: number | null;
}) {
  const maskW = Math.max(60, Math.min((height * 0.92) / 1.125, width * 0.45));
  return (
    <View style={[styles.frame, { width, height }]}>
      {cover ? (
        <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
      ) : (
        <Halftone kind="ink" width="100%" height="100%" style={StyleSheet.absoluteFill} />
      )}
      {!cover && (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', paddingTop: height * 0.12 }]}>
          <Mask width={maskW} cable={false} live={playing} bpm={bpm} />
        </View>
      )}
      <View pointerEvents="none" style={[styles.red, cover ? { height: '14%', opacity: 0.9 } : null]} />
      {bpm ? <Tape label={`${Math.round(bpm)} BPM`} rotate={-3} style={styles.tape} /> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  frame: { borderWidth: 2, borderColor: studio.textPrimary, overflow: 'hidden', backgroundColor: studio.backgroundBody },
  red: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '30%',
    backgroundColor: studio.red,
    mixBlendMode: 'multiply',
  },
  tape: { position: 'absolute', left: 10, top: 12 },
});
