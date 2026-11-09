// Top row on tab screens: logo slot on the left, Pro pill and the profile avatar on the right (like Spotify).
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/lib/auth';
import { useStore } from '@/lib/store';
import { spacing, studio, type } from '@/theme';
import { Avatar } from './ui';

/** Logo and name are still being drawn by the founder: keep the slot, don't hardcode a brand. */
export function LogoSlot() {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }} accessibilityLabel="Логотип">
      <View style={styles.logo} />
    </View>
  );
}

export function ProfileButton() {
  const profile = useAuth((s) => s.profile);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Профиль" hitSlop={4} onPress={() => router.push('/profile')}>
      <Avatar uri={profile?.avatarUrl ?? null} name={profile?.firstName ?? ''} diameter={36} />
    </Pressable>
  );
}

export function AppHeader({ title, actions }: { title?: string; actions?: ReactNode }) {
  const plan = useStore((s) => s.plan);
  return (
    <View style={styles.row}>
      {title ? <Text style={type.display}>{title}</Text> : <LogoSlot />}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}>
        {actions}
        {plan === 'free' && !title && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="StemBeat Pro"
            style={styles.pro}
            onPress={() => router.push({ pathname: '/pro', params: { reason: 'header' } })}
          >
            <Text style={[type.button, { color: studio.textPrimary }]}>Pro</Text>
          </Pressable>
        )}
        <ProfileButton />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  logo: { width: 28, height: 28, borderRadius: 8, borderWidth: 1, borderStyle: 'dashed', borderColor: '#FFFFFF59' },
  pro: { borderWidth: 1, borderColor: '#FFFFFF33', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999 },
});
