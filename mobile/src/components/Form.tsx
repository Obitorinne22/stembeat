import { Text, TextInput, View } from 'react-native';

import { brandFont, studio, type } from '@/theme';

type FieldProps = React.ComponentProps<typeof TextInput> & {
  label: string;
  prefix?: string;
  hint?: string;
  error?: string | null;
  optional?: boolean;
};

export const ERROR_COLOR = '#FF8FB4';

/** Labelled text input on the v3 tokens: outline, uppercase label, pink error line. */
export function Field({ label, prefix, hint, error, optional, style, ...input }: FieldProps) {
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={type.label}>{label}</Text>
        {optional && <Text style={[type.caption, { fontSize: 11 }]}>необязательно</Text>}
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
          {...input}
          style={[
            { flex: 1, color: studio.textPrimary, fontFamily: brandFont.regular, fontSize: 15, paddingVertical: 13 },
            input.multiline && { minHeight: 72, textAlignVertical: 'top' },
            style,
          ]}
        />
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
