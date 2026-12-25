// Profile → «Язык»: the phone's language by default, or one picked by hand (lib/i18n).
// A row with the current language opens a sheet with every language written in its own script.
import { router } from 'expo-router';
import { Check, ChevronRight } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Grabber } from './Grabber';
import { PullScroll, PullSheet } from './pull';
import { SectionLabel } from './ui';
import { LANGUAGES, phoneLang, tr, useLang, type Lang } from '@/lib/i18n';
import { font, GUTTER, spacing, studio, type, themed } from '@/theme';

const nameOf = (id: Lang) => LANGUAGES.find((l) => l.id === id)?.name ?? id;

export function LanguagePicker({ style }: { style?: object }) {
  const picked = useLang((s) => s.picked);
  const lang = useLang((s) => s.lang);
  const [open, setOpen] = useState(false);
  const { height } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();

  const choose = (close: () => void, l: Lang | null) => () => {
    close();
    if (l === picked) return;
    // The whole app redraws in the new language (root layout key); come back to the profile.
    setTimeout(() => {
      useLang.getState().pick(l);
      setTimeout(() => router.push('/profile'), 0);
    }, 260);
  };

  const row = (close: () => void, id: Lang | null, label: string, sub?: string) => {
    const on = id === picked;
    return (
      <Pressable
        key={id ?? 'phone'}
        accessibilityRole="radio"
        accessibilityState={{ selected: on }}
        accessibilityLabel={sub ? `${label}. ${sub}` : label}
        onPress={choose(close, id)}
        style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={styles.rowLabel}>
            {label}
          </Text>
          {sub ? (
            <Text numberOfLines={1} style={styles.rowSub}>
              {sub}
            </Text>
          ) : null}
        </View>
        {on ? <Check size={20} color={studio.textStrong} strokeWidth={2.4} /> : null}
      </Pressable>
    );
  };

  return (
    <View style={[{ gap: spacing[3] }, style]}>
      <SectionLabel>{tr('Язык')}</SectionLabel>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${tr('Язык')}: ${nameOf(lang)}`}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.current, pressed && { opacity: 0.7 }]}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={styles.rowLabel}>
            {nameOf(lang)}
          </Text>
          <Text numberOfLines={1} style={styles.rowSub}>
            {picked ? tr('Выбран вручную') : tr('Как на телефоне')}
          </Text>
        </View>
        <ChevronRight size={18} color={studio.textSecondary} />
      </Pressable>

      <PullSheet
        visible={open}
        onClose={() => setOpen(false)}
        strip={(close) => (
          <View style={styles.strip}>
            <Grabber onClose={close} />
            <Text style={styles.heading}>{tr('Язык')}</Text>
          </View>
        )}
      >
        {(close) => (
          <PullScroll style={{ maxHeight: height * 0.7 }} contentContainerStyle={{ paddingBottom: Math.max(bottom, spacing[4]) }}>
            {row(close, null, tr('Как на телефоне'), nameOf(phoneLang()))}
            {LANGUAGES.map((l) => row(close, l.id, l.name))}
          </PullScroll>
        )}
      </PullSheet>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  current: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    minHeight: 56,
    paddingHorizontal: spacing[4],
    paddingVertical: 10,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: studio.outline,
  },
  strip: { paddingTop: spacing[2], paddingBottom: spacing[2], paddingHorizontal: GUTTER, gap: spacing[2] },
  heading: { ...font.heading, fontSize: 22, letterSpacing: -0.4, color: studio.textStrong },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingHorizontal: GUTTER, paddingVertical: 10, minHeight: 52 },
  rowLabel: { ...font.semibold, fontSize: 16, color: studio.textStrong },
  rowSub: { ...type.caption, fontSize: 13, marginTop: 1 },
}));
