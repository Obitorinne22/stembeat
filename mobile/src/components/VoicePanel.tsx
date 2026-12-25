// Voice settings, in plain sight on the recording screen (user, 2026-12-25: could not tell whether
// тон / тембр / тональность were there at all; they sat behind «Тонкая настройка»). Ready-made voices
// first, then all sliders in four named groups. Used for one take and, before the first one, for the
// voice the next take starts with.
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Fader } from '@/components/Fader';
import { UnderlineTabs } from '@/components/Scene';
import { VOCAL_PRESETS, type VocalFx, type VocalPresetId } from '@/lib/studio';
import { font, spacing, studio, type } from '@/theme';

type Param = { key: Exclude<keyof VocalFx, 'radio'>; label: string; min: number; max: number; step: number; unit: string };
type Group = 'tone' | 'timbre' | 'space' | 'clean';

const pct = { min: 0, max: 1, step: 0.05, unit: '%' };
const db = { min: -12, max: 12, step: 0.5, unit: 'dB' };
const GROUPS: { id: Group; label: string; params: Param[] }[] = [
  {
    id: 'tone',
    label: 'Тон',
    params: [
      { key: 'pitch', label: 'Выше / ниже', min: -12, max: 12, step: 1, unit: 'пт' },
      { key: 'tune', label: 'Автотюн', ...pct },
    ],
  },
  {
    id: 'timbre',
    label: 'Тембр',
    params: [
      { key: 'low', label: 'Низ', ...db },
      { key: 'presence', label: 'Разборчивость', ...db },
      { key: 'air', label: 'Воздух', ...db },
      { key: 'gain', label: 'Усиление', ...db },
    ],
  },
  {
    id: 'space',
    label: 'Эффекты',
    params: [
      { key: 'reverb', label: 'Реверб', ...pct },
      { key: 'echo', label: 'Эхо', ...pct },
      { key: 'double', label: 'Дабл', ...pct },
    ],
  },
  {
    id: 'clean',
    label: 'Чистота',
    params: [
      { key: 'clean', label: 'Убрать шум', ...pct },
      { key: 'comp', label: 'Ровная громкость', ...pct },
      { key: 'deess', label: 'Меньше «с» и «ш»', ...pct },
    ],
  },
];

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

const fmt = (p: Param, v: number) =>
  p.unit === '%' ? `${Math.round(v * 100)}%` : `${v > 0 ? '+' : ''}${p.step < 1 ? v.toFixed(1) : v} ${p.unit}`;

export function VoicePanel({ preset, fx, onPreset, onFx, voiceKey, autoKey, onKey }: {
  preset: VocalPresetId | null;
  fx: VocalFx;
  onPreset: (p: VocalPresetId) => void;
  onFx: (patch: Partial<VocalFx>) => void;
  /** The key «Автотюн» snaps to: chosen by hand, or null = the track's own. */
  voiceKey: string | null;
  autoKey: string | null;
  onKey: (key: string | null) => void;
}) {
  const [group, setGroup] = useState<Group>('tone');
  const key = voiceKey ?? autoKey;
  const [note, mode] = (key ?? '').split(' ');
  return (
    <View style={{ gap: spacing[2] }}>
      <Chips>
        {VOCAL_PRESETS.map((p) => (
          <Chip key={p.id} label={p.label} on={preset === p.id} onPress={() => onPreset(p.id)} />
        ))}
      </Chips>
      <UnderlineTabs options={GROUPS} value={group} onChange={setGroup} />
      {GROUPS.find((g) => g.id === group)!.params.map((p) => (
        <PanelRow key={p.key} label={p.label} value={fmt(p, fx[p.key])}>
          <Fader
            accessibilityLabel={p.label}
            value={(fx[p.key] - p.min) / (p.max - p.min)}
            color={studio.textStrong}
            onChange={(x) => onFx({ [p.key]: Math.round((p.min + x * (p.max - p.min)) / p.step) * p.step })}
          />
        </PanelRow>
      ))}
      {group === 'tone' ? (
        <>
          <Text style={[type.caption, { marginTop: 2 }]}>
            {fx.tune > 0
              ? `Автотюн подтягивает голос к тональности ${key ?? '(пока ко всем нотам)'}`
              : 'Тональность для автотюна. Обычно она берётся из бита сама.'}
          </Text>
          <Chips>
            <Chip label={autoKey ? `Как у бита: ${autoKey}` : 'Как у бита'} on={!voiceKey} onPress={() => onKey(null)} />
            {NOTES.map((n) => (
              <Chip key={n} label={n} on={!!voiceKey && note === n} onPress={() => onKey(`${n} ${mode || 'minor'}`)} />
            ))}
          </Chips>
          {voiceKey ? (
            <Chips>
              <Chip label="Минор" on={mode === 'minor'} onPress={() => onKey(`${note} minor`)} />
              <Chip label="Мажор" on={mode === 'major'} onPress={() => onKey(`${note} major`)} />
            </Chips>
          ) : null}
        </>
      ) : null}
      {group === 'space' ? (
        <Chips>
          <Chip label="Голос как по рации" on={fx.radio} onPress={() => onFx({ radio: !fx.radio })} />
        </Chips>
      ) : null}
    </View>
  );
}

export function PanelRow({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  return (
    <View style={styles.row}>
      <Text numberOfLines={1} style={styles.rowLabel}>
        {label}
      </Text>
      {children}
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

function Chips({ children }: { children: ReactNode }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing[2] }}>
      {children}
    </ScrollView>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, on && { backgroundColor: studio.primary }, pressed && { opacity: 0.7 }]}
    >
      <Text style={[styles.chipText, on && { color: studio.onPrimary }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 42 },
  rowLabel: { ...font.semibold, width: 126, fontSize: 14, color: studio.textPrimary },
  rowValue: { ...font.medium, width: 54, textAlign: 'right', fontSize: 12, color: studio.textSecondary, fontVariant: ['tabular-nums'] },
  chip: { height: 38, minWidth: 44, paddingHorizontal: 15, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF14' },
  chipText: { ...font.semibold, fontSize: 14, color: studio.textPrimary },
});
