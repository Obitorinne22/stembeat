// Six squares for a one-time code. One invisible text field lies over all of them, so the keyboard's
// own suggestion, a long-press paste and the backspace work as in any field and fill every square.
import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { ERROR_COLOR } from '@/components/Form';
import { CODE_LENGTH, extractCode } from '@/lib/code';
import { studio, font } from '@/theme';
import { tr } from '@/lib/i18n';

type Props = {
  value: string;
  onChange: (digits: string) => void;
  error?: boolean;
  disabled?: boolean;
};

export function CodeInput({ value, onChange, error, disabled }: Props) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.row}>
      {Array.from({ length: CODE_LENGTH }, (_, i) => {
        const active = focused && !disabled && i === Math.min(value.length, CODE_LENGTH - 1);
        return (
          <View
            key={i}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.cell,
              !!value[i] && styles.filled,
              active && styles.active,
              error && { borderColor: ERROR_COLOR },
              disabled && { opacity: 0.6 },
            ]}
          >
            {value[i] ? <Text style={styles.digit}>{value[i]}</Text> : active ? <Caret /> : null}
          </View>
        );
      })}
      <TextInput
        accessibilityLabel={tr('Код из письма, 6 цифр')}
        value={value}
        // A tap always continues after the last digit, never in the middle.
        selection={{ start: value.length, end: value.length }}
        onChangeText={(v) => onChange(extractCode(v))}
        editable={!disabled}
        autoFocus
        keyboardType="number-pad"
        keyboardAppearance="dark"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        caretHidden
        selectionColor="transparent"
        underlineColorAndroid="transparent"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={styles.input}
      />
    </View>
  );
}

function Caret() {
  const opacity = useSharedValue(1);
  useEffect(() => {
    opacity.value = withRepeat(withTiming(0, { duration: 550 }), -1, true);
  }, [opacity]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return <Animated.View style={[styles.caret, style]} />;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  cell: {
    flex: 1,
    height: 62,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: studio.outline,
    backgroundColor: '#FFFFFF0A',
  },
  filled: { borderColor: '#FFFFFF59' },
  active: { borderColor: studio.textPrimary, borderWidth: 1.5 },
  digit: { ...font.heading, fontSize: 30, lineHeight: 38, color: studio.textPrimary },
  caret: { width: 2, height: 26, borderRadius: 1, backgroundColor: studio.textPrimary },
  // Over the squares: transparent, not hidden, so it still takes taps and the paste menu.
  input: {
    ...StyleSheet.absoluteFill,
    color: 'transparent',
    backgroundColor: 'transparent',
    fontSize: 16,
    textAlign: 'center',
    padding: 0,
  },
});
