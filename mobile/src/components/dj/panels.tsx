// Pop-up panels of the DJ console: pad modes, mixer (EQ / FX), settings, track picker, tempo/BPM
// and key. Each floats over the console; tapping outside closes it.
import { Image } from 'expo-image';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { Pressable, ScrollView, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { compatible, camelotLabel, keyLabel, parseKey, WHEEL } from '@/lib/camelot';
import {
  fixBpm,
  liveBpm,
  liveKey,
  loadTrack,
  matchKey,
  setEq,
  setFx,
  setKeylock,
  setOption,
  setPadMode,
  setRate,
  setSemi,
  tapBpm,
  toggleRecord,
  trueBpm,
  useDj,
  GATE_DIVS,
  expectTrack,
  type DeckId,
  type PadMode,
} from '@/lib/dj';
import { coverUri } from '@/lib/files';
import { useStore, type Track } from '@/lib/store';
import { pickAndProcess } from '@/lib/upload';
import { font, themed, night as studio, nightStem as stem } from '@/theme';
import { Glass } from '../Glass';
import { Knob } from '../Knob';
import { XeroxCover } from '../Scene';
import { PPS, useTrack, ZOOM_LABEL } from './parts';
import { tr } from '@/lib/i18n';

export function Overlay({ onClose, style, children }: { onClose: () => void; style: ViewStyle; children: ReactNode }) {
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable accessibilityLabel={tr('Закрыть')} style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.35)' }]} onPress={onClose} />
      <Glass island style={[styles.panel, style]}>
        {children}
      </Glass>
    </View>
  );
}

export const MODES: { id: PadMode; name: string; short: string; hold?: boolean }[] = [
  { id: 'cues', get name() { return tr('Хот-кью'); }, get short() { return tr('ХОТ-КЬЮ'); } },
  { id: 'stems', get name() { return tr('Стемы'); }, get short() { return tr('СТЕМЫ'); } },
  { id: 'sampler', get name() { return tr('Сэмплер'); }, get short() { return tr('СЭМПЛЕР'); } },
  { id: 'auto', get name() { return tr('Авто-луп'); }, get short() { return tr('АВТО-ЛУП'); } },
  { id: 'roll', get name() { return tr('Луп-ролл'); }, get short() { return tr('ЛУП-РОЛЛ'); }, hold: true },
  { id: 'fx', get name() { return tr('Пэд-FX'); }, get short() { return tr('ПЭД-FX'); }, hold: true },
];

export function ModesMenu({ id, onClose, side }: { id: DeckId; onClose: () => void; side: ViewStyle }) {
  const mode = useDj((s) => s.decks[id].padMode);
  return (
    <Overlay onClose={onClose} style={{ width: 240, bottom: 8, ...side }}>
      {MODES.map((m) => (
        <Pressable
          key={m.id}
          accessibilityRole="button"
          accessibilityState={{ selected: m.id === mode }}
          onPress={() => {
            setPadMode(id, m.id);
            onClose();
          }}
          style={[styles.row, m.id === mode && styles.rowSel]}
        >
          <Text style={[styles.rowText, m.id === mode && styles.rowTextSel]}>{m.name}</Text>
          {m.hold && <Text style={[styles.hint, m.id === mode && { color: '#0A0A0A99' }]}>{tr('ДЕРЖИ')}</Text>}
        </Pressable>
      ))}
    </Overlay>
  );
}

export function MixerPanel({ id, onClose, side }: { id: DeckId; onClose: () => void; side: ViewStyle }) {
  const d = useDj((s) => s.decks[id]);
  const [tab, setTab] = useState<'eq' | 'fx'>('eq');
  const db = (v: number) => (v >= 0.5 ? tr('0 дБ') : v < 0.03 ? tr('выкл') : tr('{0} дБ', { 0: Math.round(20 * Math.log10(Math.pow(v / 0.5, 1.6))) }));
  const filt = (v: number) => (Math.abs(v - 0.5) < 0.03 ? '—' : v < 0.5 ? tr('НЧ') : tr('ВЧ'));
  return (
    <Overlay onClose={onClose} style={{ width: 330, bottom: 8, ...side }}>
      <View style={styles.knobs}>
        {tab === 'eq' ? (
          <>
            <Knob night label={tr('ФИЛЬТР')} bipolar value={d.eq.filter} onChange={(v) => setEq(id, 'filter', v)} valueText={filt(d.eq.filter)} size={46} />
            <Knob night label={tr('НИЗ · БАС')} bipolar value={d.eq.low} onChange={(v) => setEq(id, 'low', v)} valueText={db(d.eq.low)} size={46} color={stem.bass} />
            <Knob night label={tr('СЕРЕД')} bipolar value={d.eq.mid} onChange={(v) => setEq(id, 'mid', v)} valueText={db(d.eq.mid)} size={46} color={stem.vocals} />
            <Knob night label={tr('ВЕРХ')} bipolar value={d.eq.high} onChange={(v) => setEq(id, 'high', v)} valueText={db(d.eq.high)} size={46} color={stem.drums} />
          </>
        ) : (
          <>
            <Knob night label={tr('ГЕЙТ')} value={d.fx.gate} onChange={(v) => setFx(id, 'gate', v)} valueText={`${Math.round(d.fx.gate * 100)}%`} size={46} />
            <Knob night
              label={tr('РИТМ')}
              value={d.fx.rhythm}
              onChange={(v) => setFx(id, 'rhythm', v)}
              valueText={[tr('1 доля'), '1/2', '1/4'][Math.min(GATE_DIVS.length - 1, Math.floor(d.fx.rhythm * 3))]}
              size={46}
            />
            <Knob night
              label={tr('БРЕЙК')}
              value={d.fx.brake}
              onChange={(v) => setFx(id, 'brake', v)}
              valueText={d.fx.brake < 0.34 ? tr('медленно') : d.fx.brake < 0.67 ? tr('средне') : tr('быстро')}
              size={46}
            />
            <Knob night label={tr('ФИЛЬТР')} bipolar value={d.eq.filter} onChange={(v) => setEq(id, 'filter', v)} valueText={filt(d.eq.filter)} size={46} />
          </>
        )}
      </View>
      <View style={styles.seg}>
        {(['eq', 'fx'] as const).map((t) => (
          <Pressable key={t} accessibilityRole="tab" accessibilityState={{ selected: tab === t }} onPress={() => setTab(t)} style={[styles.segBtn, tab === t && styles.segOn]}>
            <Text style={[styles.segText, tab === t && { color: studio.textStrong }]}>{t.toUpperCase()}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.note}>
        {tab === 'eq'
          ? tr('Низ убирает бас, середина вокал и остальное, верх ударные. Влево до упора: полностью.')
          : tr('Гейт рубит звук в ритм. Брейк: скорость остановки на пэде «Брейк».')}
      </Text>
    </Overlay>
  );
}

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const s = useDj();
  const toggle = (label: string, on: boolean, press: () => void, rec = false) => (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: on }} onPress={press} style={[styles.tg, on && styles.tgOn]}>
      <View style={[styles.dot, on && { backgroundColor: rec ? '#E3262B' : studio.textStrong }]} />
      <Text style={[styles.tgText, on && { color: studio.textStrong }]}>{label}</Text>
    </Pressable>
  );
  const chips = <T,>(label: string, opts: [T, string][], cur: T, set: (v: T) => void) => (
    <View style={styles.srow}>
      <Text style={styles.rowText}>{label}</Text>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {opts.map(([v, n]) => (
          <Pressable key={n} onPress={() => set(v)} style={[styles.chip, v === cur && styles.chipOn]}>
            <Text style={[styles.chipText, v === cur && { color: studio.onPrimary }]}>{n}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
  return (
    <Overlay onClose={onClose} style={{ width: 330, top: 8, right: 8 }}>
      <View style={{ flexDirection: 'row', gap: 6, marginBottom: 6 }}>
        {toggle(tr('Запись'), !!s.recStart, toggleRecord, true)}
        {toggle(tr('Автоплей'), s.autoplay, () => setOption({ autoplay: !s.autoplay }))}
        {toggle(tr('Квантайз'), s.quantize, () => setOption({ quantize: !s.quantize }))}
      </View>
      {chips(tr('Бит-сетка'), [[true, tr('Показать')], [false, tr('Скрыть')]], s.grid, (v) => setOption({ grid: v }))}
      {chips(tr('Вид волны'), [['stems', tr('Стемы')], ['mono', tr('Одноцвет')]], s.display, (v) => setOption({ display: v as 'stems' | 'mono' }))}
      <View style={styles.srow}>
        <Text style={styles.rowText}>{tr('Масштаб волны')}</Text>
        <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}>
          <Pressable accessibilityLabel={tr('Мельче')} onPress={() => setOption({ zoom: Math.max(0, s.zoom - 1) })} style={[styles.chip, s.zoom === 0 && { opacity: 0.4 }]}>
            <Text style={styles.chipText}>−</Text>
          </Pressable>
          <View style={[styles.chip, styles.chipOn]}>
            <Text style={[styles.chipText, { color: studio.onPrimary }]}>{ZOOM_LABEL[s.zoom] ?? '1×'}</Text>
          </View>
          <Pressable accessibilityLabel={tr('Крупнее')} onPress={() => setOption({ zoom: Math.min(PPS.length - 1, s.zoom + 1) })} style={[styles.chip, s.zoom === PPS.length - 1 && { opacity: 0.4 }]}>
            <Text style={styles.chipText}>+</Text>
          </Pressable>
        </View>
      </View>
      <Text style={styles.note}>{tr('Или сведи и разведи два пальца на волне.')}</Text>
    </Overlay>
  );
}

export function TrackPicker({ id, onClose, side }: { id: DeckId; onClose: () => void; side: ViewStyle }) {
  const tracks = useStore((s) => s.tracks);
  const here = useDj((s) => s.decks[id].trackId);
  const there = useDj((s) => s.decks[id === 'A' ? 'B' : 'A'].trackId);
  const list = tracks.filter((t) => t.status === 'done');
  return (
    <Overlay onClose={onClose} style={{ width: 340, top: 8, bottom: 8, ...side }}>
      <Text style={[styles.title, { marginBottom: 6 }]}>{tr('ТРЕК НА ДЕКУ')}{' '}{id}</Text>
      {list.length === 0 && <Text style={styles.note}>{tr('В Медиатеке пока нет готовых треков. Загрузи трек, и он появится здесь.')}</Text>}
      <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 2 }}>
        {list.map((t) => (
          <Pressable
            key={t.id}
            accessibilityRole="button"
            onPress={() => {
              if (t.id !== here) loadTrack(id, t);
              onClose();
            }}
            style={[styles.trow, t.id === here && styles.rowSel]}
          >
            <Cover track={t} size={36} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={[styles.rowText, t.id === here && styles.rowTextSel]}>
                {t.title}
              </Text>
              <Text numberOfLines={1} style={[styles.sub, t.id === here && { color: '#0A0A0A99' }]}>
                {[t.bpm ? `${Math.round(t.bpm)} BPM` : null, parseKey(t.key) ? camelotLabel(parseKey(t.key)!) : null, t.jobId && !t.demo ? tr('стемы') : tr('оригинал')]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
            {(t.id === here || t.id === there) && (
              <Text style={[styles.hint, t.id === here && { color: '#0A0A0A99' }]}>{tr('НА')}{' '}{t.id === here ? id : id === 'A' ? 'B' : 'A'}</Text>
            )}
          </Pressable>
        ))}
      </ScrollView>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          // The console stays open: the track splits in the background and lands on this deck.
          onClose();
          void pickAndProcess(null, { open: false }).then((tid) => {
            if (tid) expectTrack(id, tid);
          });
        }}
        style={[styles.wide, { marginTop: 8 }]}
      >
        <Text style={styles.rowText}>{tr('+ Загрузить новый трек')}</Text>
      </Pressable>
    </Overlay>
  );
}

/** Square cover, or the four stem colours when the track has none. */
export function Cover({ track, size }: { track: Track | null; size: number }) {
  const uri = track ? coverUri(track) : null;
  if (uri) return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size * 0.12 }} />;
  // Xerox halftone from the track id (Hella Sound), dim while the deck is empty.
  return (
    <View style={{ opacity: track ? 1 : 0.35 }}>
      <XeroxCover size={size} radius={size * 0.12} />
    </View>
  );
}

/** A button that steps once on touch and keeps stepping while held. */
function HoldStep({ label, onStep }: { label: string; onStep: () => void }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);
  const go = (wait: number) => {
    timer.current = setTimeout(() => {
      onStep();
      go(70);
    }, wait);
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tr('Темп {label}', { label })}
      onPressIn={() => {
        onStep();
        go(380);
      }}
      onPressOut={stop}
      style={({ pressed }) => [styles.step, pressed && { backgroundColor: 'rgba(255,255,255,0.16)' }]}
    >
      <Text style={styles.stepText}>{label}</Text>
    </Pressable>
  );
}

/** Drag left/right to slow down or speed up: 0.1 BPM every 8 px, like a fine pitch strip. */
function BpmStrip({ onDrag }: { onDrag: (bpmDelta: number) => void }) {
  const [dx, setDx] = useState(0);
  const move = (x: number) => {
    setDx((v) => v + x);
    onDrag(x / 80);
  };
  const pan = Gesture.Pan()
    .minDistance(0)
    .onChange((e) => {
      scheduleOnRN(move, e.changeX);
    });
  const ticks = Array.from({ length: 41 }, (_, i) => i);
  return (
    <GestureDetector gesture={pan}>
      <View style={styles.strip} accessibilityLabel={tr('Тяни влево или вправо, чтобы менять темп')}>
        <View style={[styles.stripTicks, { transform: [{ translateX: (((dx % 16) + 16) % 16) - 8 }] }]}>
          {ticks.map((i) => (
            <View key={i} style={{ width: 1, height: i % 5 === 0 ? 18 : 9, backgroundColor: 'rgba(255,255,255,0.35)' }} />
          ))}
        </View>
        <View style={styles.stripNeedle} />
        <Text style={styles.stripHint}>{tr('‹ медленнее · тяни · быстрее ›')}</Text>
      </View>
    </GestureDetector>
  );
}

export function BpmPanel({ id, onClose, side }: { id: DeckId; onClose: () => void; side: ViewStyle }) {
  const d = useDj((s) => s.decks[id]);
  const track = useTrack(d.trackId);
  const taps = useRef<number[]>([]);
  const [hit, setHit] = useState(false);
  const bpm = liveBpm(d, track);
  const known = !!track?.bpm;
  const setBpm = (v: number) => {
    const base = trueBpm(deck0(), track);
    if (base > 0) setRate(id, v / base);
  };
  // Read the deck fresh: a held button steps many times between renders.
  const deck0 = () => useDj.getState().decks[id];
  const step = (delta: number) => setBpm(liveBpm(deck0(), track) + delta);
  const tap = () => {
    const now = Date.now();
    taps.current = [...taps.current.filter((x) => now - x < 2500), now];
    setHit(true);
    setTimeout(() => setHit(false), 90);
    const t = taps.current;
    if (t.length >= 4) tapBpm(id, 60000 / ((t[t.length - 1] - t[0]) / (t.length - 1)));
  };
  // Fills the console's height in two columns, so nothing is cut off at the bottom and nothing
  // scrolls (user report, 2026-11-25).
  const tapButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tr('Отстучать темп')}
      onPressIn={tap}
      style={[styles.tap, { flex: 1, height: undefined, minHeight: 44 }, hit && { backgroundColor: studio.primary }]}
    >
      <Text style={[styles.tapText, hit && { color: studio.onPrimary }]}>TAP</Text>
    </Pressable>
  );
  return (
    <Overlay onClose={onClose} style={{ top: 8, bottom: 8, left: '9%', right: '9%', padding: 14 }}>
      <View style={{ flex: 1, flexDirection: 'row', gap: 14 }}>
        <View style={{ flex: 1, gap: 8 }}>
          <Text style={styles.title}>{tr('ТЕМП ДЕКИ')}{' '}{id}</Text>
          {known ? (
            <>
              <Text style={styles.big}>
                {bpm.toFixed(1)}
                <Text style={styles.bigSub}>  {(d.rate >= 1 ? '+' : '') + ((d.rate - 1) * 100).toFixed(1)}%</Text>
              </Text>
              <BpmStrip onDrag={(delta) => setBpm(liveBpm(deck0(), track) + delta)} />
              <View style={styles.steps}>
                <HoldStep label="−1" onStep={() => step(-1)} />
                <HoldStep label="−0.1" onStep={() => step(-0.1)} />
                <HoldStep label="+0.1" onStep={() => step(0.1)} />
                <HoldStep label="+1" onStep={() => step(1)} />
              </View>
              {/* Big jumps (user, 2026-11-28: «по одному добавлять это вообще пипец»). */}
              <View style={styles.steps}>
                <HoldStep label="−10" onStep={() => step(-10)} />
                <HoldStep label="−5" onStep={() => step(-5)} />
                <HoldStep label="+5" onStep={() => step(5)} />
                <HoldStep label="+10" onStep={() => step(10)} />
              </View>
              <View style={{ flex: 1 }} />
              <Pressable onPress={() => setRate(id, 1)} style={styles.wide}>
                <Text style={styles.rowText}>{tr('Сбросить темп (0%)')}</Text>
              </Pressable>
            </>
          ) : (
            <Text style={styles.note}>{tr('BPM у трека не определился. Отстучи доли пальцем по кнопке TAP (4 раза и больше), и сетка с SYNC заработают.')}</Text>
          )}
        </View>
        <View style={{ flex: 1, gap: 8 }}>
          {known && (
            <>
              <Text style={styles.note}>{tr('BPM определился неверно? Исправь сетку: вдвое быстрее, медленнее или отстучи доли (4+ раза).')}</Text>
              <View style={styles.steps}>
                {[
                  ['÷2', 0.5],
                  ['×2', 2],
                  [tr('Как было'), 0],
                ].map(([n, f]) => (
                  <Pressable key={n} onPress={() => fixBpm(id, f as number)} style={[styles.step, !f && { flex: 2 }]}>
                    <Text style={styles.stepText}>{n}</Text>
                  </Pressable>
                ))}
              </View>
            </>
          )}
          {tapButton}
        </View>
      </View>
    </Overlay>
  );
}

export function KeyPanel({ id, onClose, side }: { id: DeckId; onClose: () => void; side: ViewStyle }) {
  const d = useDj((s) => s.decks[id]);
  const oid: DeckId = id === 'A' ? 'B' : 'A';
  const o = useDj((s) => s.decks[oid]);
  const track = useTrack(d.trackId);
  const otrack = useTrack(o.trackId);
  const k = liveKey(d, track);
  const ok = liveKey(o, otrack);
  if (!k)
    return (
      <Overlay onClose={onClose} style={{ width: 300, top: 8, ...side }}>
        <Text style={styles.note}>{tr('У этого трека нет тональности. Она появится, когда трек разделится на сервере.')}</Text>
      </Overlay>
    );
  return (
    <Overlay onClose={onClose} style={{ width: 320, top: 8, ...side }}>
      <Text style={styles.title}>{tr('ТОНАЛЬНОСТЬ ДЕКИ')}{' '}{id}</Text>
      <Text style={styles.big}>
        {camelotLabel(k)}
        <Text style={styles.bigSub}>
          {'  '}
          {keyLabel(k)}
          {d.semi ? tr(' · {0}{semi} пт', { 0: d.semi > 0 ? '+' : '', semi: d.semi }) : ''}
          {d.rendering ? tr(' · считаем…') : ''}
        </Text>
      </Text>
      <View style={styles.wheel}>
        {WHEEL.map((w, i) => {
          const me = camelotLabel(w) === camelotLabel(k);
          const them = ok && camelotLabel(w) === camelotLabel(ok);
          const good = ok && compatible(w, ok);
          return (
            <View key={i} style={[styles.wk, good && styles.wkOk, them && { borderColor: stem.other, borderWidth: 2 }, me && styles.wkMe]}>
              <Text style={[styles.wkText, good && { color: studio.textPrimary }, me && { color: studio.onPrimary }]}>{i + 1}A</Text>
            </View>
          );
        })}
      </View>
      <Text style={styles.note}>
        {ok
          ? tr('Дека {oid}: {1} (обведена). Светлые ключи сводятся с ней без фальши. Сейчас {2}.', { oid, 1: camelotLabel(ok), 2: compatible(k, ok) ? tr('совместимы') : tr('не совместимы') })
          : tr('На деке {oid} нет трека с тональностью.', { oid })}
      </Text>
      <View style={styles.steps}>
        {[
          [tr('−1 пт'), -1],
          [tr('+1 пт'), 1],
          [tr('Как было'), 0],
        ].map(([n, x]) => (
          <Pressable key={n} onPress={() => setSemi(id, x ? d.semi + (x as number) : 0)} style={[styles.step, !x && { flex: 2 }]}>
            <Text style={styles.stepText}>{n}</Text>
          </Pressable>
        ))}
      </View>
      <Pressable onPress={() => matchKey(id)} style={styles.wide}>
        <Text style={styles.rowText}>{tr('Подогнать к деке')}{' '}{oid}</Text>
      </Pressable>
      <View style={styles.srow}>
        <Text style={[styles.rowText, { flex: 1 }]}>{tr('Keylock: тон не меняется от темпа')}</Text>
        <Pressable accessibilityRole="switch" accessibilityState={{ checked: d.keylock }} onPress={() => setKeylock(id, !d.keylock)} style={[styles.sw, d.keylock && styles.swOn]}>
          <View style={[styles.swKnob, d.keylock && styles.swKnobOn]} />
        </Pressable>
      </View>
    </Overlay>
  );
}

const styles = themed(() => StyleSheet.create({
  panel: { position: 'absolute', borderRadius: 22, padding: 10, gap: 8 },
  row: { height: 36, borderRadius: 12, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  trow: { height: 50, borderRadius: 12, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowSel: { backgroundColor: studio.primary },
  rowText: { ...font.semibold, fontSize: 13.5, color: studio.textPrimary },
  rowTextSel: { color: studio.onPrimary },
  sub: { ...font.regular, fontSize: 11, color: studio.textSecondary },
  hint: { ...font.display, fontSize: 10, letterSpacing: 1.5, color: studio.textSecondary },
  title: { ...font.display, fontSize: 11, letterSpacing: 2, color: studio.textSecondary },
  big: { ...font.numeric, fontSize: 26, color: studio.textStrong, fontVariant: ['tabular-nums'] },
  bigSub: { ...font.semibold, fontSize: 12, color: studio.textSecondary },
  note: { ...font.regular, fontSize: 11.5, lineHeight: 16, color: studio.textSecondary },
  knobs: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 },
  seg: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.35)' },
  segBtn: { flex: 1, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: 'rgba(255,255,255,0.14)' },
  segText: { ...font.display, fontSize: 13, letterSpacing: 2, color: studio.textSecondary },
  tg: { flex: 1, height: 56, borderRadius: 14, borderWidth: 1, borderColor: studio.hairline, alignItems: 'center', justifyContent: 'center', gap: 6 },
  tgOn: { borderColor: 'rgba(255,255,255,0.4)' },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: studio.vinylOff },
  tgText: { ...font.semibold, fontSize: 12, color: studio.textSecondary },
  srow: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  chip: { height: 28, paddingHorizontal: 10, borderRadius: 9, borderWidth: 1, borderColor: studio.hairline, justifyContent: 'center' },
  chipOn: { backgroundColor: studio.primary, borderColor: 'transparent' },
  chipText: { ...font.semibold, fontSize: 12, color: studio.textSecondary },
  steps: { flexDirection: 'row', gap: 6 },
  step: { flex: 1, height: 36, borderRadius: 11, borderWidth: 1, borderColor: studio.outline, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontFamily: 'JetBrainsMono_600SemiBold', fontSize: 13, color: studio.textPrimary },
  wide: { height: 36, borderRadius: 11, borderWidth: 1, borderColor: studio.outline, alignItems: 'center', justifyContent: 'center' },
  strip: {
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: studio.outline,
    backgroundColor: 'rgba(255,255,255,0.05)',
    overflow: 'hidden',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  stripTicks: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  stripNeedle: { position: 'absolute', top: 6, bottom: 6, left: '50%', width: 2, marginLeft: -1, backgroundColor: studio.textPrimary, borderRadius: 1 },
  stripHint: { ...font.regular, fontSize: 10, color: studio.textSecondary, marginBottom: 3, backgroundColor: 'rgba(5,5,7,0.6)', paddingHorizontal: 6 },
  tap: { height: 50, borderRadius: 14, borderWidth: 1, borderColor: studio.outline, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  tapText: { ...font.display, fontSize: 15, letterSpacing: 3, color: studio.textStrong },
  wheel: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  wk: { width: 46, height: 26, borderRadius: 8, borderWidth: 1, borderColor: studio.hairline, alignItems: 'center', justifyContent: 'center' },
  wkOk: { borderColor: 'rgba(255,255,255,0.3)' },
  wkMe: { backgroundColor: studio.primary, borderColor: 'transparent' },
  wkText: { ...font.mono, fontSize: 11, color: studio.textMuted },
  sw: { width: 46, height: 28, borderRadius: 14, backgroundColor: studio.vinylOff, padding: 3 },
  swOn: { backgroundColor: studio.primary },
  swKnob: { width: 22, height: 22, borderRadius: 11, backgroundColor: studio.textSecondary },
  swKnobOn: { backgroundColor: studio.onPrimary, transform: [{ translateX: 18 }] },
}));
