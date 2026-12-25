// HELLA SOUND wordmark: Oswald Bold, uppercase, the S of SOUND in signal red.
import { Text, type StyleProp, type TextStyle } from 'react-native';

import { brandRed, brandFont, studio } from '@/theme';

export function Wordmark({ size = 22, style }: { size?: number; style?: StyleProp<TextStyle> }) {
  return (
    <Text
      accessibilityRole="header"
      accessibilityLabel="Hella Sound"
      numberOfLines={1}
      style={[
        {
          fontFamily: brandFont.heading,
          fontSize: size,
          lineHeight: Math.round(size * 1.2),
          letterSpacing: size * 0.02,
          textTransform: 'uppercase',
          color: studio.textPrimary,
        },
        style,
      ]}
    >
      HELLA <Text style={{ color: brandRed }}>S</Text>OUND
    </Text>
  );
}
