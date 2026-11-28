// Track art from the Hella Sound concept (replaces the big record on the track screen): a paper
// frame with the cover, or without one the mask drawn as a halftone of dots that pulses on the beat
// (DotMask), plus a BPM tape sticker. No fixed red band any more (user, 2026-11-28: «почему квадрат
// внизу красный»): red now only flashes with the beat and lights the mouth EQ.
// The art is a plain square in the middle (cover or dot mask), like an album cover; the wide crop
// cut pictures badly (user, 2026-11-28). Tapping it opens the cover big, like Spotify.
import { Image } from 'expo-image';
import { X } from 'lucide-react-native';
import { memo, useState } from 'react';
import { Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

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
  const [open, setOpen] = useState(false);
  // Just a square in the middle, like an album cover in Spotify; no wide frame around it
  // (user, 2026-11-28: «убери этот прямоугольник и сделай просто квадрат»).
  const side = Math.max(60, Math.min(width, height));
  return (
    <View style={[styles.area, { width, height }]} pointerEvents="box-none">
      <View style={{ width: side, height: side }}>
        {cover ? (
          <Pressable accessibilityRole="imagebutton" accessibilityLabel="Открыть обложку" onPress={() => setOpen(true)}>
            <Image source={{ uri: cover }} style={[styles.cover, { width: side, height: side }]} contentFit="cover" transition={200} />
          </Pressable>
        ) : (
          <View style={[styles.frame, { width: side, height: side }]}>
            <DotMask width={side - 4} height={side - 4} playing={playing} bpm={bpm} beatBpm={beatBpm} beatOffset={beatOffset} />
          </View>
        )}
        {bpm ? <Tape label={`${Math.round(bpm)} BPM`} rotate={-3} style={styles.tape} /> : null}
      </View>
      {cover ? <CoverViewer uri={cover} visible={open} onClose={() => setOpen(false)} /> : null}
    </View>
  );
});

/** The cover big on black, Spotify-like: tap anywhere or the cross to close. */
function CoverViewer({ uri, visible, onClose }: { uri: string; visible: boolean; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  const side = Math.min(width - 32, height * 0.7);
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable accessibilityLabel="Закрыть обложку" onPress={onClose} style={styles.viewer}>
        <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={40} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(8,8,8,0.72)' }]} />
        <Image source={{ uri }} style={{ width: side, height: side, borderRadius: 6 }} contentFit="cover" />
        <View style={[styles.close, { top: top + 12 }]}>
          <X size={20} color={studio.textPrimary} />
        </View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  area: { alignItems: 'center', justifyContent: 'center' },
  cover: { borderRadius: 6 },
  viewer: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  close: {
    position: 'absolute',
    right: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  frame: { borderWidth: 2, borderColor: studio.textPrimary, overflow: 'hidden', backgroundColor: studio.backgroundBody },
  tape: { position: 'absolute', left: 10, top: 12 },
});
