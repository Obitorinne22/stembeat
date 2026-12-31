// The one place that says what the app's logo is. Screens draw <Logo>, <LogoAvatar> and <Wordmark>,
// never the mark itself. Since 2026-12-31 it is the bess music «bm» monogram (components/BmLogo.tsx).
import { memo } from 'react';
import { View } from 'react-native';

import { studio } from '@/theme';
import { BmMark, bmHeight } from './BmLogo';

export { Wordmark } from './Wordmark';

export const Logo = BmMark;
export const logoHeight = (width: number) => bmHeight(width);

/** Default profile picture: the monogram on a disc of the theme's own panel colour. */
export const LogoAvatar = memo(function LogoAvatar({ diameter }: { diameter: number; seed?: string }) {
  return (
    <View
      style={{
        width: diameter,
        height: diameter,
        borderRadius: diameter / 2,
        backgroundColor: studio.panelRaised,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <BmMark width={diameter * 0.6} style={{ marginLeft: diameter * 0.02 }} />
    </View>
  );
});
