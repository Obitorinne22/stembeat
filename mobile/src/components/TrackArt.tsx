// Track art from the Hella Sound concept (replaces the big record on the track screen): a paper
// frame with the cover, or without one the mask drawn as a halftone of dots that pulses on the beat
// (DotMask), plus a BPM tape sticker. No fixed red band any more (user, 2026-11-28: «почему квадрат
// внизу красный»): red now only flashes with the beat and lights the mouth EQ.
// A cover is shown square, like a real release cover, on a dimmed blur of itself; the wide crop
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
  const side = Math.max(60, Math.min(width - 24, height - 20));
  return (
    <View style={[styles.frame, { width, height }]}>
      {cover ? (
        <>
          <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={24} />
          <View style={[StyleSheet.absoluteFill, styles.dim]} />
          <View style={styles.center} pointerEvents="box-none">
            <Pressable accessibilityRole="imagebutton" accessibilityLabel="Открыть обложку" onPress={() => setOpen(true)}>
              <Image source={{ uri: cover }} style={[styles.cover, { width: side, height: side }]} contentFit="cover" transition={200} />
            </Pressable>
          </View>
          <CoverViewer uri={cover} visible={open} onClose={() => setOpen(false)} />
        </>
      ) : (
        <DotMask width={width - 4} height={height - 4} playing={playing} bpm={bpm} beatBpm={beatBpm} beatOffset={beatOffset} />
      )}
      {bpm ? <Tape label={`${Math.round(bpm)} BPM`} rotate={-3} style={styles.tape} /> : null}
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
  dim: { backgroundColor: 'rgba(10,10,10,0.55)' },
  center: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  cover: { borderRadius: 4, borderWidth: 1, borderColor: '#EDEBE64D' },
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
