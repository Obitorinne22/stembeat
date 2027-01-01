// Top row on tab screens: bess music wordmark on the left, Pro pill and the profile avatar on the right (like Spotify).
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/lib/auth';
import { useStore } from '@/lib/store';
import { spacing, studio, type, themed } from '@/theme';
import { Logo } from './Logo';
import { Avatar } from './ui';
import { Wordmark } from './Wordmark';
import { tr } from '@/lib/i18n';
import { APP_NAME } from '@/lib/brand';

/**
 * The logo spot on welcome and Pro: the app logo (components/Logo.tsx) (it used to be an empty slot
 * until the logo was drawn). `size` is the mask width; the EQ mouth jumps when `live`.
 */
export function LogoPlaceholder({ size = 140, live = true }: { size?: number; caption?: boolean; live?: boolean }) {
  return (
    <View accessibilityLabel={APP_NAME} style={{ alignItems: 'center' }}>
      <Logo width={size} live={live} />
    </View>
  );
}

/** Top-left of the tab screens: the bess music wordmark. */
export function LogoSlot() {
  return <Wordmark size={22} />;
}

export function ProfileButton() {
  const profile = useAuth((s) => s.profile);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={tr('Профиль')} hitSlop={4} onPress={() => router.push('/profile')}>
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
            accessibilityLabel={`${APP_NAME} Pro`}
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

const styles = themed(() => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  pro: { borderWidth: 1.5, borderColor: studio.outline, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999 },
}));
