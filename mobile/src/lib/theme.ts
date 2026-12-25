// Light or dark (user, 2026-12-25): the phone's setting by default, or one picked in the profile.
// What it does to the colours is in theme/scheme.ts; the root layout draws the app again after it.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SystemUI from 'expo-system-ui';
import { Appearance, AppState } from 'react-native';
import { create } from 'zustand';

import { applyScheme, phoneScheme, scheme, type Scheme } from '@/theme/scheme';
import { studio } from '@/theme';

const KEY = 'hella-theme';

type ThemeState = {
  /** The theme on screen. */
  scheme: Scheme;
  /** The theme it should be. Differs from `scheme` while a screen that would lose work is open. */
  wanted: Scheme;
  /** null = follow the phone. */
  picked: Scheme | null;
  ready: boolean;
  /** Set by hand just now: does not wait for the profile to close. */
  now: boolean;
  pick: (s: Scheme | null) => void;
};

/** Alerts, menus, the keyboard and Apple's glass are drawn by the system: it must know our choice. */
function tellSystem(picked: Scheme | null) {
  try {
    Appearance.setColorScheme?.(picked ?? 'auto');
  } catch {}
}

export const useTheme = create<ThemeState>()((set) => ({
  scheme: scheme(),
  wanted: scheme(),
  picked: null,
  ready: false,
  now: false,
  pick: (picked) => {
    tellSystem(picked);
    set({ picked, wanted: picked ?? phoneScheme(), now: true });
    void (picked ? AsyncStorage.setItem(KEY, picked) : AsyncStorage.removeItem(KEY)).catch(() => {});
  },
}));

/** Under every screen: seen behind the keyboard and while a screen opens. */
const paintWindow = () => void SystemUI.setBackgroundColorAsync(studio.backgroundBody).catch(() => {});

/** Puts the wanted theme on; every screen must be drawn again after it (key in the root layout). */
export function settleTheme() {
  const { wanted } = useTheme.getState();
  applyScheme(wanted);
  useTheme.setState({ scheme: wanted, now: false });
  paintWindow();
}

/** Reads the user's choice before the first screen is drawn (the root layout waits for `ready`). */
export async function initTheme() {
  try {
    const saved = await AsyncStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark') {
      tellSystem(saved);
      useTheme.setState({ picked: saved, wanted: saved });
    }
  } catch {}
  settleTheme();
  useTheme.setState({ ready: true });
}

/** Follows the phone while nothing is picked by hand. Returns the way to stop. */
export function followPhone() {
  const sync = () => {
    // iOS draws a hidden app in both themes for the app switcher and reports each: not a real change.
    if (AppState.currentState !== 'active' || useTheme.getState().picked) return;
    const wanted = phoneScheme();
    if (wanted !== useTheme.getState().wanted) useTheme.setState({ wanted });
  };
  const a = Appearance.addChangeListener(sync);
  const b = AppState.addEventListener('change', sync);
  return () => {
    a.remove();
    b.remove();
  };
}
