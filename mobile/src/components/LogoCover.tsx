// A small cover for a track without a picture: our logo on black, like its big cover in the player
// (user, 2026-12-25: the cover stays black, the colour is only around it). A picture, not dots drawn
// one by one: lists show many of these at once.
import { Image } from 'expo-image';
import { memo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { tr } from '@/lib/i18n';
import { themed, night as studio } from '@/theme';

const LOGO = require('../../assets/art/logo.png');

export const LogoCover = memo(function LogoCover({ size, radius, style }: { size: number; radius: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View
      accessibilityLabel={tr('Без обложки')}
      style={[styles.box, { width: size, height: size, borderRadius: radius }, style, radius > 0 && styles.edge]}
    >
      <Image source={LOGO} style={{ width: size, height: size }} contentFit="contain" />
    </View>
  );
});

const styles = themed(() => StyleSheet.create({
  box: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: studio.backgroundBody },
  // Black on a black list needs an edge to read as a cover (radius 0: the parent rounds it and draws the edge).
  edge: { borderWidth: StyleSheet.hairlineWidth, borderColor: studio.outline },
}));
