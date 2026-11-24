// Bottom sheet for one tool on the track screen (Темп, Тон, Луп, Метроном, Эффекты), as in the mockup:
// title + note, big value, option chips (or knobs for FX), one switch, «Сбросить» and «Готово».
import { Animated, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { usePlayer } from '@/lib/player';
import { toolsOf, useStore, type Track } from '@/lib/store';
import { DEFAULT_TOOLS, KEYS, LOOPS, signed, TEMPOS, transposeKey, type Tools } from '@/lib/tools';
import { GUTTER, spacing, studio, type } from '@/theme';
import { Knob } from './Knob';
import { PillButton } from './ui';
import { useDragToClose } from './useDragToClose';

export type ToolId = 'tempo' | 'key' | 'loop' | 'metro' | 'fx';

type Sheet = {
  title: string;
  note: string;
  big: string;
  sub: string;
  options: { label: string; on: boolean; pick: () => void }[];
  toggle: { label: string; value: boolean; set: (v: boolean) => void };
  reset: () => void;
};

export function ToolSheet({ track, tool, onClose }: { track: Track; tool: ToolId | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const drag = useDragToClose(onClose);
  const setTools = useStore((s) => s.setTools);
  const t = toolsOf(track);
  const set = (patch: Partial<Tools>) => setTools(track.id, patch);
  const rendering = usePlayer((p) => p.rendering);
  const fxFailed = usePlayer((p) => p.fxFailed);
  const live = usePlayer((p) => p.engine === 'native');
  const server = !track.demo && !!track.jobId;
  const baseBpm = track.bpm ?? 0;
  const bpm = Math.round(baseBpm * t.tempo);

  const sheets: Record<ToolId, Sheet> = {
    tempo: {
      title: 'Темп',
      note: baseBpm ? `оригинал ${Math.round(baseBpm)} BPM` : '',
      big: `${t.tempo}×`,
      sub: `${bpm ? `${bpm} BPM · ` : ''}${t.keepKey ? 'тональность не меняется' : 'тональность меняется вместе с темпом'}`,
      options: TEMPOS.map((x) => ({ label: `${x}×`, on: t.tempo === x, pick: () => set({ tempo: x }) })),
      toggle: { label: 'Сохранять тональность', value: t.keepKey, set: (v) => set({ keepKey: v }) },
      reset: () => set({ tempo: 1, keepKey: true }),
    },
    key: {
      title: 'Тональность',
      note: track.key ? `оригинал ${track.key}` : '',
      big: signed(t.key),
      sub: `полутонов${track.key ? ` · ${transposeKey(track.key, t.key)}` : ''}`,
      options: KEYS.map((x) => ({ label: signed(x), on: t.key === x, pick: () => set({ key: x }) })),
      toggle: { label: 'Сохранять темп', value: t.keepTempo, set: (v) => set({ keepTempo: v }) },
      reset: () => set({ key: 0, keepTempo: true }),
    },
    loop: {
      title: 'Луп',
      note: '',
      big: LOOPS[t.loop],
      sub: bpm
        ? 'Повторяет такты с того места, где сейчас играет. Перемотай, чтобы выбрать другой кусок'
        : 'Повторяет кусок трека по кругу. Темп трека не определён, такт считаю как при 120 BPM',
      options: LOOPS.map((l, i) => ({ label: l, on: t.loop === i, pick: () => set({ loop: i as Tools['loop'] }) })),
      toggle: { label: 'Плавный переход на стыке', value: t.smoothLoop, set: (v) => set({ smoothLoop: v }) },
      reset: () => set({ loop: 0, smoothLoop: true }),
    },
    metro: {
      title: 'Метроном',
      note: bpm ? `${bpm} BPM` : '',
      big: t.metro ? 'Вкл' : 'Выкл',
      sub: bpm ? 'Щелчок в такт, слышно только тебе' : 'Нужен темп трека: он появится после обработки на сервере',
      options: [
        { label: 'Выкл', on: !t.metro, pick: () => set({ metro: false }) },
        { label: 'Вкл', on: t.metro, pick: () => set({ metro: true }) },
      ],
      toggle: { label: 'Акцент на первую долю', value: t.accent, set: (v) => set({ accent: v }) },
      reset: () => set({ metro: false, accent: true }),
    },
    fx: {
      title: 'Эффекты',
      note: 'на весь микс',
      big: '',
      sub: '',
      options: [],
      toggle: { label: 'Нормализовать громкость', value: t.normalize, set: (v) => set({ normalize: v }) },
      reset: () => set({ fx: DEFAULT_TOOLS.fx, normalize: true }),
    },
  };

  const sh = tool ? sheets[tool] : null;
  const fx = t.fx;
  const setFx = (patch: Partial<Tools['fx']>) => set({ fx: { ...fx, ...patch } });
  const filterText = Math.abs(fx.filter - 0.5) < 0.02 ? 'выкл' : fx.filter < 0.5 ? 'низы' : 'верха';

  return (
    <Modal visible={!!sh} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable accessibilityLabel="Закрыть" style={{ flex: 1 }} onPress={onClose} />
        {sh && (
          <Animated.View
            accessibilityViewIsModal
            style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing[6]) }, drag.style]}
          >
            {/* Pull the top strip down to close. */}
            <View {...drag.handlers} style={{ paddingBottom: 4 }}>
              <View style={styles.handle} />
              <View style={styles.head}>
                <Text style={[type.title, { fontSize: 26, lineHeight: 30 }]}>{sh.title}</Text>
                <Text style={[type.mono, { fontSize: 13 }]}>{sh.note}</Text>
              </View>
            </View>

            {sh.big !== '' && (
              <>
                <Text style={[styles.big, { fontVariant: ['tabular-nums'] }]}>{sh.big}</Text>
                <Text style={[type.caption, { textAlign: 'center', marginTop: 2 }]}>{sh.sub}</Text>
              </>
            )}

            {sh.options.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                {sh.options.map((o) => (
                  <Pressable
                    key={o.label}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: o.on }}
                    onPress={o.pick}
                    style={[styles.chip, o.on && styles.chipOn]}
                  >
                    <Text style={[type.tab, { fontSize: 13, color: o.on ? studio.onPrimary : '#B4B4BC' }]}>{o.label}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}

            {tool === 'fx' && (
              <View style={styles.knobs}>
                <Knob
                  label="РЕВЕРБ"
                  value={fx.reverb}
                  onChange={(v) => setFx({ reverb: v })}
                  valueText={`${Math.round(fx.reverb * 100)}%`}
                />
                <Knob
                  label="ЭХО"
                  value={fx.echo}
                  onChange={(v) => setFx({ echo: v })}
                  valueText={`${Math.round(fx.echo * 100)}%`}
                />
                <Knob label="ФИЛЬТР" bipolar value={fx.filter} onChange={(v) => setFx({ filter: v })} valueText={filterText} />
                <Knob
                  label="ЛИМИТ"
                  value={fx.limit}
                  onChange={(v) => setFx({ limit: v })}
                  valueText={`-${(3 * (1 - fx.limit)).toFixed(1)} dB`}
                />
              </View>
            )}

            <View style={styles.toggle}>
              <Text style={[type.bodyStrong, { flex: 1, fontSize: 14 }]}>{sh.toggle.label}</Text>
              <Switch
                accessibilityLabel={sh.toggle.label}
                value={sh.toggle.value}
                onValueChange={sh.toggle.set}
                trackColor={{ true: studio.primary, false: '#FFFFFF26' }}
                thumbColor={sh.toggle.value ? studio.onPrimary : studio.textSecondary}
                ios_backgroundColor="#FFFFFF26"
              />
            </View>
            {(tool === 'key' || tool === 'fx') && (
              <Text style={[type.caption, { fontSize: 11, marginTop: spacing[2] }]}>
                {live
                  ? tool === 'fx'
                    ? 'Реверб, эхо и фильтр слышно сразу. Лимит и нормализация применяются при сохранении.'
                    : t.keepTempo
                      ? 'Тон меняется сразу, темп остаётся прежним.'
                      : 'Тон и темп меняются вместе, как на виниле.'
                  : rendering
                  ? 'Готовлю звук на сервере, несколько секунд…'
                  : fxFailed
                    ? 'Сервер не успел приготовить звук. Сдвинь ползунок ещё раз или проверь, что ПК с сервером включён.'
                  : !server && tool === 'fx'
                    ? 'Эффекты работают, когда трек разложен на сервере.'
                    : !server && t.keepTempo
                      ? 'Без сервера Тон слышно, если выключить «Сохранять темп»: тогда он меняется вместе с темпом, как на виниле.'
                    : tool === 'fx'
                      ? 'Реверб, эхо и фильтр слышно через несколько секунд после того, как отпустишь ползунок. Лимит и нормализация применяются при сохранении.'
                      : t.keepTempo
                        ? 'Тон меняет сервер, темп остаётся прежним.'
                        : 'Тон и темп меняются вместе, как на виниле.'}
              </Text>
            )}

            <View style={styles.actions}>
              <PillButton label="Сбросить" variant="outline" onPress={sh.reset} style={{ flex: 1 }} />
              <PillButton label="Готово" onPress={onClose} style={{ flex: 2 }} />
            </View>
          </Animated.View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#050507B3' },
  sheet: {
    backgroundColor: studio.backgroundSheet,
    borderTopWidth: 1,
    borderTopColor: '#FFFFFF1F',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 10,
    paddingHorizontal: GUTTER,
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: '#FFFFFF40', marginTop: 2 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 },
  big: {
    fontFamily: 'Manrope_700Bold',
    fontSize: 56,
    lineHeight: 64,
    color: studio.textPrimary,
    textAlign: 'center',
    marginTop: 10,
  },
  chips: { gap: spacing[2], paddingVertical: spacing[4], flexGrow: 1, justifyContent: 'center' },
  chip: { borderRadius: 999, paddingVertical: 9, paddingHorizontal: 16, borderWidth: 1, borderColor: '#FFFFFF26' },
  chipOn: { backgroundColor: studio.primary, borderColor: studio.primary },
  knobs: { flexDirection: 'row', justifyContent: 'space-around', paddingTop: spacing[5], paddingBottom: spacing[2] },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    marginTop: spacing[4],
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: studio.hairline,
  },
  actions: { flexDirection: 'row', gap: spacing[2], marginTop: 18 },
});
