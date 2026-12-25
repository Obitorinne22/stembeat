// Nickname input that says while you type whether it is free, and offers similar free ones when not.
// The database has the last word (profiles.username is unique whatever the case), this only warns early.
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { freeSimilarUsernames, normalizeUsername, takenUsernames, useAuth, USERNAME_RE } from '@/lib/auth';
import { spacing, studio, type } from '@/theme';
import { tr } from '@/lib/i18n';
import { Field } from './Form';

type Answer = { name: string; free: boolean; offers: string[] };

export function UsernameField({ value, onChange, showErrors }: { value: string; onChange: (v: string) => void; showErrors: boolean }) {
  const own = useAuth((s) => s.profile?.username);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const valid = USERNAME_RE.test(value);
  const ask = valid && value !== own;

  useEffect(() => {
    if (!ask) return;
    let live = true;
    const t = setTimeout(async () => {
      const taken = await takenUsernames([value]);
      // No network: say nothing here, saving checks again.
      if (!live || !taken) return;
      const free = !taken.has(value);
      setAnswer({ name: value, free, offers: [] });
      if (free) return;
      const offers = await freeSimilarUsernames(value);
      if (live) setAnswer({ name: value, free, offers });
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [ask, value]);

  // An answer belongs to the nickname it was asked for.
  const known = ask && answer?.name === value ? answer : null;
  const bad = (value !== '' && !valid) || (showErrors && !value);

  return (
    <View style={{ gap: spacing[2] }}>
      <Field
        label={tr('Никнейм')}
        prefix="@"
        value={value}
        onChangeText={(v) => onChange(normalizeUsername(v))}
        placeholder="nickname"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        textContentType="username"
        maxLength={24}
        hint={known?.free ? tr('@{0} свободен', { 0: value }) : tr('По нему тебя найдут на сцене. Латиница, цифры, точка и _')}
        error={
          bad
            ? tr('От 3 до 24 символов: латиница, цифры, точка или _')
            : known && !known.free
              ? tr('@{0} уже занят', { 0: value })
              : null
        }
      />
      {known && known.offers.length > 0 && (
        <View style={{ gap: 6 }}>
          <Text style={[type.caption, { fontSize: 12 }]}>{tr('Похожие свободные:')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] }}>
            {known.offers.map((name) => (
              <Pressable
                key={name}
                accessibilityRole="button"
                onPress={() => onChange(name)}
                hitSlop={4}
                style={{ borderWidth: 1, borderColor: studio.outline, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9 }}
              >
                <Text style={[type.caption, { color: studio.textPrimary }]}>@{name}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}
