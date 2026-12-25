// Track art from the Hella Sound concept (replaces the big record on the track screen): 
// the cover, or without one the mask drawn as a halftone of dots that pulses on the beat
// (DotMask), in a rounded square like every cover. No fixed red band any more (user, 2026-11-28: «почему квадрат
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
import { DOCK_CARD_RADIUS } from './DockPanel';
import { tr } from '@/lib/i18n';

export const TrackArt = memo(function TrackArt({
  width,
  height,
  seed,
  cover,
  playing,
  bpm,
  beatBpm,
  beatOffset,
}: {
  width: number;
  height: number;
  /** The track's id, for the colour behind the mask. */
  seed: string;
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
          <Pressable accessibilityRole="imagebutton" accessibilityLabel={tr('Открыть обложку')} onPress={() => setOpen(true)}>
            <Image source={{ uri: cover }} style={[styles.cover, { width: side, height: side }]} contentFit="cover" transition={200} />
          </Pressable>
        ) : (
          <View style={[styles.frame, { width: side, height: side }]}>
            <DotMask width={side} height={side} seed={seed} playing={playing} bpm={bpm} beatBpm={beatBpm} beatOffset={beatOffset} />
          </View>
        )}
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
      <Pressable accessibilityLabel={tr('Закрыть обложку')} onPress={onClose} style={styles.viewer}>
        <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={40} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(8,8,8,0.72)' }]} />
        <Image source={{ uri }} style={{ width: side, height: side, borderRadius: DOCK_CARD_RADIUS }} contentFit="cover" />
        <View style={[styles.close, { top: top + 12 }]}>
          <X size={20} color={studio.textPrimary} />
        </View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  area: { alignItems: 'center', justifyContent: 'center' },
  cover: { borderRadius: DOCK_CARD_RADIUS },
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
  // The dots themselves are cut by the rounded square: no frame or second square inside.
  frame: { borderRadius: DOCK_CARD_RADIUS, overflow: 'hidden', backgroundColor: studio.backgroundBody },
});
