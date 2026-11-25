// Shared building blocks on the v3 tokens. Screens use these instead of styling buttons themselves.
import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { size as touch, spacing, stem, studio, type } from '@/theme';
import { glass } from './Glass';

type PillProps = {
  label: string;
  onPress?: () => void;
  variant?: 'primary' | 'outline' | 'solid';
  small?: boolean;
  icon?: ReactNode;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

/**
 * Glass pills (user asked, 2026-11-09): translucent frosted fill, light hairline border, white text.
 * primary = a bit brighter, outline = quieter, solid = the old white pill for rare main CTAs.
 */
export function PillButton({ label, onPress, variant = 'primary', icon, disabled, style, accessibilityLabel, small }: PillProps) {
  const solid = variant === 'solid';
  const strong = variant === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.pill,
        small && styles.pillSmall,
        solid
          ? styles.pillPrimary
          : { borderWidth: StyleSheet.hairlineWidth * 2, borderColor: strong ? glass.borderStrong : glass.border },
        { opacity: disabled ? 0.4 : pressed ? 0.75 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] },
        style,
      ]}
    >
      {!solid && (
        <>
          <BlurView intensity={24} tint="dark" style={StyleSheet.absoluteFill} />
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: strong ? glass.fillStrong : glass.fill }]}
          />
        </>
      )}
      {/* In a View so the icon stacks above the blur layers on every platform (bare SVG did not on web). */}
      {icon ? <View>{icon}</View> : null}
      <Text
        style={[
          type.button,
          small && { fontSize: 12, letterSpacing: 1.6 },
          { color: solid ? studio.onPrimary : studio.textPrimary },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function IconButton({
  children,
  onPress,
  label,
  filled,
  bordered = true,
  diameter = touch.touchMin,
  disabled,
}: {
  children: ReactNode;
  onPress?: () => void;
  label: string;
  filled?: boolean;
  bordered?: boolean;
  diameter?: number;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      hitSlop={Math.max(0, (touch.touchMin - diameter) / 2)}
      style={({ pressed }) => [
        {
          width: diameter,
          height: diameter,
          borderRadius: diameter / 2,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: filled ? studio.primary : bordered ? glass.fill : 'transparent',
          borderWidth: bordered && !filled ? StyleSheet.hairlineWidth * 2 : 0,
          borderColor: glass.border,
          opacity: disabled ? 0.35 : pressed ? 0.75 : 1,
        },
      ]}
    >
      {children}
    </Pressable>
  );
}

/**
 * Segmented control with equal-width segments (the presets row: Оригинал · Бит · Минус · Акапелла).
 * Every segment gets flex: 1 so the pills line up evenly no matter the label length.
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: {
  options: { id: T; label: string }[];
  value: T | null;
  onChange: (id: T) => void;
  accessibilityLabel: string;
}) {
  return (
    <View accessibilityRole="tablist" accessibilityLabel={accessibilityLabel} style={styles.segmented}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <Pressable
            key={o.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.id)}
            style={[styles.segment, on && styles.segmentOn]}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={[type.tab, { fontSize: 13, letterSpacing: 1.2, color: on ? studio.onPrimary : studio.textPrimary }]}
            >
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function SectionLabel({ children, right }: { children: string; right?: ReactNode }) {
  return (
    <View style={styles.sectionRow}>
      <Text style={type.label}>{children}</Text>
      {right}
    </View>
  );
}

/** Profile avatar: photo if set, otherwise the initial inside a thin 4-stem ring (as in the mockups). */
export function Avatar({ uri, name, diameter = 36 }: { uri: string | null; name: string; diameter?: number }) {
  const ring = Math.max(2, Math.round(diameter / 18));
  const inner = diameter - ring * 2;
  const initial = (name.trim()[0] ?? '♪').toUpperCase();
  return (
    <View style={{ width: diameter, height: diameter, borderRadius: diameter / 2, overflow: 'hidden' }}>
      <View style={StyleSheet.absoluteFill}>
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <View style={{ flex: 1, backgroundColor: stem.other }} />
          <View style={{ flex: 1, backgroundColor: stem.vocals }} />
        </View>
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <View style={{ flex: 1, backgroundColor: stem.bass }} />
          <View style={{ flex: 1, backgroundColor: stem.drums }} />
        </View>
      </View>
      <View
        style={{
          position: 'absolute',
          left: ring,
          top: ring,
          width: inner,
          height: inner,
          borderRadius: inner / 2,
          backgroundColor: studio.backgroundBody,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        {uri ? (
          <Image source={{ uri }} style={{ width: inner, height: inner }} contentFit="cover" transition={200} />
        ) : (
          <Text style={[type.tab, { fontSize: inner * 0.45, letterSpacing: 0, color: studio.textPrimary }]}>{initial}</Text>
        )}
      </View>
    </View>
  );
}

/** Four dots showing which stems a preset keeps. */
export function StemDots({ mix }: { mix: Record<keyof typeof stem, number> }) {
  return (
    <View style={{ flexDirection: 'row', gap: spacing[1] }}>
      {(Object.keys(stem) as (keyof typeof stem)[]).map((id) => {
        const lv = mix[id];
        return (
          <View
            key={id}
            style={{
              width: 10,
              height: 10,
              borderRadius: 5,
              backgroundColor: lv >= 0.5 ? stem[id] : lv > 0 ? `${stem[id]}55` : 'transparent',
              borderWidth: lv > 0 ? 0 : 1,
              borderColor: studio.outline,
            }}
          />
        );
      })}
    </View>
  );
}

export const Hairline = () => <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: studio.hairline }} />;

const styles = StyleSheet.create({
  pill: {
    minHeight: touch.touchMin,
    borderRadius: 999,
    overflow: 'hidden',
    paddingHorizontal: spacing[5],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[2],
  },
  pillPrimary: { backgroundColor: studio.primary },
  pillSmall: { minHeight: 36, paddingHorizontal: spacing[4] },
  pillOutline: { borderWidth: 1, borderColor: studio.outline },
  segmented: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: studio.outline,
    borderRadius: 999,
    padding: 3,
  },
  segment: {
    flex: 1,
    flexBasis: 0,
    minHeight: 38,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing[1],
  },
  segmentOn: { backgroundColor: studio.primary },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
