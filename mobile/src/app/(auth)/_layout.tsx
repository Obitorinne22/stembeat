import { Stack } from 'expo-router';

import { studio } from '@/theme';

export default function AuthLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: studio.backgroundBody } }} />;
}
