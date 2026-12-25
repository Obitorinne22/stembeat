// A small cover for a track without a picture: our logo on the track's own dark colour, the same
// colour as its big cover in the player (lib/artColor.ts). A picture, not dots drawn one by one:
// lists show many of these at once.
import { Image } from 'expo-image';
import { memo } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { artColor } from '@/lib/artColor';
import { tr } from '@/lib/i18n';

const LOGO = require('../../assets/art/logo.png');

export const LogoCover = memo(function LogoCover({ seed, size, radius, style }: {
  seed: string;
  size: number;
  radius: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      accessibilityLabel={tr('Без обложки')}
      style={[{ width: size, height: size, borderRadius: radius, overflow: 'hidden', backgroundColor: artColor(seed).base }, style]}
    >
      <Image source={LOGO} style={{ width: size, height: size }} contentFit="contain" />
    </View>
  );
});
