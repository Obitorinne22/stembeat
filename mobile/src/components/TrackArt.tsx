// Track art from the Hella Sound concept (replaces the big record on the track screen): a paper
// frame with the cover, or without one the mask drawn as a halftone of dots that pulses on the beat
// (DotMask), plus a BPM tape sticker. No fixed red band any more (user, 2026-11-28: «почему квадрат
// внизу красный»): red now only flashes with the beat and lights the mouth EQ.
import { Image } from 'expo-image';
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { studio } from '@/theme';
import { DotMask } from './DotMask';
import { Tape } from './ui';

export const TrackArt = memo(function TrackArt({
  width,
  height,
  cover,
  playing,
  bpm,
  beatBpm,
  beatOffset,
}: {
  width: number;
  height: number;
  cover?: string | null;
  playing: boolean;
  bpm?: number | null;
  beatBpm?: number | null;
  beatOffset?: number | null;
}) {
  return (
    <View style={[styles.frame, { width, height }]}>
      {cover ? (
        <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
      ) : (
        <DotMask width={width - 4} height={height - 4} playing={playing} bpm={bpm} beatBpm={beatBpm} beatOffset={beatOffset} />
      )}
      {bpm ? <Tape label={`${Math.round(bpm)} BPM`} rotate={-3} style={styles.tape} /> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  frame: { borderWidth: 2, borderColor: studio.textPrimary, overflow: 'hidden', backgroundColor: studio.backgroundBody },
  tape: { position: 'absolute', left: 10, top: 12 },
});
