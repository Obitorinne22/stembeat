// BESS MUSIC wordmark: Oswald Bold, uppercase, the M of MUSIC in the logo red. Name in lib/brand.ts.
import { Text, type StyleProp, type TextStyle } from 'react-native';

import { APP_NAME, WORDMARK } from '@/lib/brand';
import { brandRed, brandFont, studio } from '@/theme';

export function Wordmark({ size = 22, style }: { size?: number; style?: StyleProp<TextStyle> }) {
  const [first, second] = WORDMARK;
  return (
    <Text
      accessibilityRole="header"
      accessibilityLabel={APP_NAME}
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
      {first} <Text style={{ color: brandRed }}>{second[0]}</Text>
      {second.slice(1)}
    </Text>
  );
}
