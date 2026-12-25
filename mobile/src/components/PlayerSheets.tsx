// The player's sheets (user, 2026-12-25, laid out like Spotify's): «⋯» menu, «Очередь» with
// Перемешать and Таймер сна, and «Устройства» (this phone, Bluetooth and AirPlay). See-through
// frosted panels a little over half the screen, a grabber on top, closed by a swipe down.
import * as Haptics from 'expo-haptics';
import {
  Bluetooth,
  Check,
  Headphones,
  ListMusic,
  ListPlus,
  Moon,
  Pencil,
  Share2,
  Smartphone,
  Speaker,
  X,
} from 'lucide-react-native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AudioRoute, RoutePickerView, type AudioOutput } from '../../modules/audio-route';
import { CoverDisc } from './CoverDisc';
import { Backdrop } from './Backdrop';
import { Grabber } from './Grabber';
import { PullScroll, PullSheet } from './pull';
import { coverUri } from '@/lib/files';
import { playTrack, setSleepTimer, upcoming, usePlayer } from '@/lib/player';
import { usePlayMode } from '@/lib/playMode';
import { useStore, type Track } from '@/lib/store';
import { removeFromQueue, SLEEP_MINUTES, useUpNext, type Sleep } from '@/lib/upNext';
import { font, GUTTER, spacing, studio, themed, tint } from '@/theme';
import { tr } from '@/lib/i18n';

function Strip({ title, close }: { title: string; close: () => void }) {
  return (
    <View style={styles.strip}>
      <Grabber onClose={close} />
      <Text style={styles.heading}>{title}</Text>
    </View>
  );
}

function Row({ icon, label, sub, onPress, right }: { icon: ReactNode; label: string; sub?: string; onPress?: () => void; right?: ReactNode }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={sub ? `${label}. ${sub}` : label}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}
    >
      <View style={styles.rowIcon}>{icon}</View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={styles.rowLabel}>
          {label}
        </Text>
        {sub ? (
          <Text numberOfLines={2} style={styles.rowSub}>
            {sub}
          </Text>
        ) : null}
      </View>
      {right}
    </Pressable>
  );
}

const ICON = themed(() => ({ size: 22, color: studio.textStrong, strokeWidth: 2 }));

/** The playing track's colours, for the sheets on Android (see PullSheet's `behind`). */
function Behind() {
  const id = usePlayer((s) => s.trackId);
  const track = useStore((s) => s.tracks.find((t) => t.id === (id ?? s.nowPlayingId)));
  return track ? <Backdrop still uri={coverUri(track)} seed={track.id} /> : null;
}

// ---------- «⋯» ----------

export function MoreSheet({
  visible,
  onClose,
  onShare,
  onAddToQueue,
  onQueue,
  onEdit,
}: {
  visible: boolean;
  onClose: () => void;
  onShare: () => void;
  onAddToQueue: () => void;
  onQueue: () => void;
  onEdit: () => void;
}) {
  const { bottom } = useSafeAreaInsets();
  // Each choice closes the menu first and runs once it has fully gone: a sheet opened while another
  // Modal is still closing is often not shown on iOS, and the menu's own onClose must not undo it.
  const next = useRef<(() => void) | null>(null);
  const pick = (close: () => void, then: () => void) => () => {
    next.current = then;
    close();
  };
  const closed = () => {
    onClose();
    const then = next.current;
    next.current = null;
    if (then) setTimeout(then, 120);
  };
  return (
    <PullSheet behind={<Behind />} visible={visible} onClose={closed} strip={(close) => <Strip title={tr('Трек')} close={close} />}>
      {(close) => (
        <View style={{ paddingBottom: Math.max(bottom, spacing[4]) }}>
          <Row icon={<Share2 {...ICON} />} label={tr('Поделиться')} onPress={pick(close, onShare)} />
          <Row icon={<ListPlus {...ICON} />} label={tr('Добавить в очередь')} onPress={pick(close, onAddToQueue)} />
          <Row icon={<ListMusic {...ICON} />} label={tr('Перейти к очереди')} onPress={pick(close, onQueue)} />
          <Row icon={<Pencil {...ICON} />} label={tr('Изменить название и обложку')} onPress={pick(close, onEdit)} />
        </View>
      )}
    </PullSheet>
  );
}

// ---------- «Очередь» ----------

function useMinuteTick() {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((x) => x + 1), 20_000);
    return () => clearInterval(t);
  }, []);
}

export function sleepLabel(sleep: Sleep) {
  if (!sleep) return tr('Таймер сна');
  if (sleep.kind === 'end') return tr('До конца трека');
  const left = Math.max(1, Math.ceil((sleep.at - Date.now()) / 60_000));
  return tr('Сон через {left} мин', { left });
}

function TrackLine({ track, onPress, right }: { track: Track; onPress?: () => void; right?: ReactNode }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tr('Играть {title}', { title: track.title })}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}
    >
      <CoverDisc size={44} uri={coverUri(track)} style={{ borderRadius: 10 }} />
      <Text numberOfLines={1} style={[styles.rowLabel, { flex: 1 }]}>
        {track.title}
      </Text>
      {right}
    </Pressable>
  );
}

export function QueueSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { height } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const tracks = useStore((s) => s.tracks);
  const currentId = usePlayer((s) => s.trackId);
  const shuffle = usePlayMode((s) => s.shuffle);
  const toggleShuffle = usePlayMode((s) => s.toggleShuffle);
  const repeat = usePlayMode((s) => s.repeat);
  const sleep = useUpNext((s) => s.sleep);
  const items = useUpNext((s) => s.items);
  const [picking, setPicking] = useState(false);
  useMinuteTick();

  const byId = (id: string) => tracks.find((t) => t.id === id);
  const current = currentId ? byId(currentId) : undefined;
  // Recomputed on every render: the list follows the queue, Вразброс and Повтор as they change.
  void items;
  void repeat;
  const { lined, next, shuffled } = upcoming();

  return (
    <PullSheet
      behind={<Behind />}
      visible={visible}
      onClose={() => {
        setPicking(false);
        onClose();
      }}
      style={{ height: Math.round(height * 0.6) }}
      strip={(close) => <Strip title={picking ? tr('Таймер сна') : tr('Очередь')} close={close} />}
    >
      {() => (
        <View style={{ flex: 1 }}>
          {picking ? (
            <PullScroll contentContainerStyle={{ paddingBottom: spacing[3] }}>
              {SLEEP_MINUTES.map((m) => (
                <Row
                  key={m}
                  icon={<Moon {...ICON} />}
                  label={tr('{m} минут', { m })}
                  right={sleep?.kind === 'minutes' && sleep.minutes === m ? <Check {...ICON} /> : null}
                  onPress={() => {
                    setSleepTimer(m);
                    setPicking(false);
                  }}
                />
              ))}
              <Row
                icon={<Moon {...ICON} />}
                label={tr('До конца трека')}
                right={sleep?.kind === 'end' ? <Check {...ICON} /> : null}
                onPress={() => {
                  setSleepTimer('end');
                  setPicking(false);
                }}
              />
              {sleep ? (
                <Row
                  icon={<X {...ICON} />}
                  label={tr('Выключить таймер')}
                  onPress={() => {
                    setSleepTimer(null);
                    setPicking(false);
                  }}
                />
              ) : null}
            </PullScroll>
          ) : (
            <PullScroll contentContainerStyle={{ paddingBottom: spacing[3] }}>
              {current ? (
                <>
                  <Text style={styles.section}>{tr('Сейчас играет')}</Text>
                  <TrackLine track={current} />
                </>
              ) : null}
              {lined.length ? (
                <>
                  <Text style={styles.section}>{tr('Далее в очереди')}</Text>
                  {lined.map((id, i) => {
                    const t = byId(id);
                    if (!t) return null;
                    return (
                      <TrackLine
                        key={`${id}-${i}`}
                        track={t}
                        onPress={() => {
                          removeFromQueue(i);
                          playTrack(id);
                        }}
                        right={
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={tr('Убрать из очереди {title}', { title: t.title })}
                            onPress={() => removeFromQueue(i)}
                            hitSlop={10}
                            style={styles.smallRound}
                          >
                            <X size={16} color={studio.textStrong} />
                          </Pressable>
                        }
                      />
                    );
                  })}
                </>
              ) : null}
              <Text style={styles.section}>{shuffled ? tr('Дальше вразброс из Медиатеки') : tr('Дальше из Медиатеки')}</Text>
              {next.length ? (
                next.map((id) => {
                  const t = byId(id);
                  return t ? <TrackLine key={id} track={t} onPress={() => playTrack(id)} /> : null;
                })
              ) : (
                <Text style={styles.empty}>{tr('Это последний трек. Добавь ещё через «+» или включи повтор.')}</Text>
              )}
            </PullScroll>
          )}
          {/* Перемешать and Таймер сна at the bottom, like Spotify's queue. Text-only pills (app-design-standard). */}
          <View style={[styles.footer, { paddingBottom: Math.max(bottom, spacing[3]) }]}>
            <Chip
              on={shuffle}
              label={tr('Перемешать')}
              onPress={() => {
                void Haptics.selectionAsync();
                toggleShuffle();
              }}
            />
            <Chip
              on={!!sleep || picking}
              label={sleepLabel(sleep)}
              onPress={() => setPicking((p) => !p)}
            />
          </View>
        </View>
      )}
    </PullSheet>
  );
}

function Chip({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, on && styles.chipOn, pressed && { opacity: 0.8 }]}
    >
      <Text numberOfLines={1} style={[styles.chipText, on && { color: studio.onPrimary }]}>
        {label}
      </Text>
    </Pressable>
  );
}

// ---------- «Устройства» ----------

const deviceName = () =>
  Platform.OS === 'ios' ? ((Platform as { isPad?: boolean }).isPad ? tr('Этот iPad') : tr('Этот iPhone')) : tr('Этот телефон');

function outputIcon(o: AudioOutput | undefined) {
  const t = o?.type ?? '';
  if (/Bluetooth|Headphones|Headset/i.test(t)) return <Headphones {...ICON} />;
  if (/AirPlay|HDMI|Car|USB|LineOut/i.test(t)) return <Speaker {...ICON} />;
  return <Smartphone {...ICON} />;
}

const onPhone = (o: AudioOutput | undefined) => !o || /BuiltIn/i.test(o.type);

export function DevicesSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { bottom } = useSafeAreaInsets();
  // Read fresh on every render; a route change (headphones in or out, AirPlay picked) re-renders.
  const [, bump] = useState(0);
  useEffect(() => {
    if (!AudioRoute || !visible) return;
    const sub = AudioRoute.addListener('onRouteChange', () => bump((x) => x + 1));
    return () => sub.remove();
  }, [visible]);
  const outputs: AudioOutput[] = visible && AudioRoute ? AudioRoute.outputs() : [];
  const out = outputs[0];
  const here = onPhone(out);

  return (
    <PullSheet behind={<Behind />} visible={visible} onClose={onClose} strip={(close) => <Strip title={tr('Устройства')} close={close} />}>
      {() => (
        <View style={{ paddingBottom: Math.max(bottom, spacing[4]) }}>
          <Text style={styles.section}>{tr('Сейчас играет на')}</Text>
          <Row
            icon={here ? <Smartphone {...ICON} /> : outputIcon(out)}
            label={here ? deviceName() : (out?.name ?? deviceName())}
            sub={here ? tr('Динамик телефона') : tr('Через {0}', { 0: Platform.OS === 'ios' ? ((Platform as { isPad?: boolean }).isPad ? 'iPad' : 'iPhone') : tr('телефон') })}
            right={<View style={styles.liveDot} />}
          />
          <Text style={styles.section}>{tr('Другие устройства')}</Text>
          <Text style={styles.hint}>
            {Platform.OS === 'ios'
              ? tr('Наушники, колонки и телевизоры с AirPlay. Список показывает сам iPhone.')
              : tr('Bluetooth-наушники и колонки подключаются в настройках телефона.')}
          </Text>
          <OutputButton />
        </View>
      )}
    </PullSheet>
  );
}

/**
 * «Bluetooth и AirPlay». On the iPhone the whole pill is Apple's own route picker (drawn see-through
 * over our label), the only way an app may open that list. Android and Expo Go open Bluetooth
 * settings instead.
 */
function OutputButton() {
  const label = (
    <View pointerEvents="none" style={styles.outputInner}>
      <Bluetooth size={18} color={studio.onPrimary} strokeWidth={2.2} />
      <Text style={styles.outputText}>{tr('Bluetooth и AirPlay')}</Text>
    </View>
  );
  if (Platform.OS === 'ios' && RoutePickerView) {
    return (
      <View accessible accessibilityRole="button" accessibilityLabel={tr('Bluetooth и AirPlay')} style={styles.output}>
        {label}
        <RoutePickerView tint="#00000000" activeTint="#00000000" style={StyleSheet.absoluteFill} />
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tr('Bluetooth и AirPlay')}
      onPress={() => {
        if (Platform.OS === 'android') void Linking.sendIntent('android.settings.BLUETOOTH_SETTINGS').catch(() => Linking.openSettings());
        else void Linking.openSettings();
      }}
      style={({ pressed }) => [styles.output, pressed && { opacity: 0.85 }]}
    >
      {label}
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  strip: { paddingTop: spacing[2], paddingBottom: spacing[2], paddingHorizontal: GUTTER, gap: spacing[2] },
  heading: { ...font.heading, fontSize: 22, letterSpacing: -0.4, color: studio.textStrong },
  section: { ...font.semibold, fontSize: 13, color: studio.textSecondary, paddingHorizontal: GUTTER, marginTop: spacing[3], marginBottom: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingHorizontal: GUTTER, paddingVertical: 10, minHeight: 52 },
  rowIcon: { width: 28, alignItems: 'center' },
  rowLabel: { ...font.semibold, fontSize: 16, color: studio.textStrong },
  rowSub: { ...font.regular, fontSize: 13, color: studio.textSecondary, marginTop: 1 },
  empty: { ...font.regular, fontSize: 14, color: studio.textSecondary, paddingHorizontal: GUTTER, paddingVertical: spacing[2] },
  hint: { ...font.regular, fontSize: 14, lineHeight: 19, color: studio.textSecondary, paddingHorizontal: GUTTER, marginBottom: spacing[3] },
  smallRound: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: tint(0.18),
  },
  footer: {
    flexDirection: 'row',
    gap: spacing[2],
    paddingHorizontal: GUTTER,
    paddingTop: spacing[3],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: studio.hairline,
  },
  chip: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: spacing[3],
    backgroundColor: tint(0.2),
  },
  chipOn: { backgroundColor: studio.primary },
  chipText: { ...font.semibold, fontSize: 15, color: studio.textStrong },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: studio.textStrong },
  output: {
    marginHorizontal: GUTTER,
    height: 50,
    borderRadius: 25,
    overflow: 'hidden',
    backgroundColor: studio.primary,
    justifyContent: 'center',
  },
  outputInner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  outputText: { ...font.headingSemi, fontSize: 16, color: studio.onPrimary },
}));
