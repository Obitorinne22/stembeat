import { Eye, EyeOff } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { studio, type, font } from '@/theme';
import { tr } from '@/lib/i18n';

type FieldProps = React.ComponentProps<typeof TextInput> & {
  label: string;
  prefix?: string;
  hint?: string;
  error?: string | null;
  optional?: boolean;
  /** Password field with an eye button that shows or hides what was typed. */
  password?: boolean;
};

export const ERROR_COLOR = studio.red;

/** Labelled text input on the v3 tokens: outline, uppercase label, pink error line. */
export function Field({ label, prefix, hint, error, optional, password, style, ...input }: FieldProps) {
  const [shown, setShown] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={type.label}>{label}</Text>
        {optional && <Text style={[type.caption, { fontSize: 11 }]}>{tr('необязательно')}</Text>}
      </View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 2,
          borderWidth: 1,
          borderColor: error ? ERROR_COLOR : studio.outline,
          borderRadius: 14,
          paddingHorizontal: 14,
        }}
      >
        {prefix && <Text style={[type.body, { color: studio.textSecondary }]}>{prefix}</Text>}
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={studio.textMuted}
          keyboardAppearance="dark"
          selectionColor={studio.textPrimary}
          {...input}
          style={[
            { flex: 1, color: studio.textPrimary, ...font.regular, fontSize: 15, paddingVertical: 13 },
            // Hidden password: the brand font has no «●» glyph, so iOS fell back and drew the dots
            // black on the dark field, only the last typed letter showed white (user, 2026-11-28).
            // The system font draws them in the text colour.
            password && !shown && { fontFamily: undefined, letterSpacing: 2 },
            input.multiline && { minHeight: 72, textAlignVertical: 'top' },
            style,
          ]}
          {...(password ? { secureTextEntry: !shown, autoCapitalize: 'none' as const, autoCorrect: false } : null)}
        />
        {password && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={shown ? tr('Скрыть пароль') : tr('Показать пароль')}
            hitSlop={10}
            onPress={() => setShown((v) => !v)}
            style={{ paddingLeft: 8, paddingVertical: 8 }}
          >
            {shown ? <EyeOff size={18} color={studio.textSecondary} /> : <Eye size={18} color={studio.textSecondary} />}
          </Pressable>
        )}
      </View>
      {error ? (
        <Text style={[type.caption, { fontSize: 12, color: ERROR_COLOR }]}>{error}</Text>
      ) : hint ? (
        <Text style={[type.caption, { fontSize: 12 }]}>{hint}</Text>
      ) : null}
    </View>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <Text accessibilityLiveRegion="polite" style={[type.caption, { color: ERROR_COLOR, textAlign: 'center' }]}>
      {message}
    </Text>
  );
}
