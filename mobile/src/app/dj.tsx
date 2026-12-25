// DJ console (user asked, 2026-11-24: «пульт как в Serato, только в нашем стиле»). Landscape: track
// bar on top, jog wheels with channel faders at the sides, both stem waveforms in the middle,
// transport + crossfader and pads at the bottom. Engine: lib/dj.ts. Mockup:
// https://claude.ai/artifact/UUQPAhgsgrZfQ3VgjpSMYu
import * as ScreenOrientation from 'expo-screen-orientation';
import { Redirect, router } from 'expo-router';
import { ChevronDown, Repeat, Settings2, SlidersVertical, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BeatTicks, Crossfader, DeckWave, DjFader, fmtTime, Jog, Overview, useTrack } from '@/components/dj/parts';
import { BpmPanel, Cover, KeyPanel, MixerPanel, MODES, ModesMenu, SettingsPanel, TrackPicker } from '@/components/dj/panels';
import { Mask } from '@/components/Mask';
import { Wordmark } from '@/components/Wordmark';
import { camelotLabel, compatible } from '@/lib/camelot';
import { DJ_ENABLED } from '@/lib/features';
import {
  AUTO_LOOPS,
  bend,
  clearCue,
  closeDj,
  cueDown,
  cueUp,
  liveBpm,
  liveKey,
  loadTrack,
  PAD_FX,
  padDown,
  padUp,
  PITCH_RANGE,
  resizeLoop,
  ROLLS,
  SAMPLE_NAMES,
  setDeckUi,
  setLoop,
  setRate,
  setVol,
  setXf,
  sync,
  togglePlay,
  toggleRecord,
  useDj,
  type DeckId,
} from '@/lib/dj';
import { useStore } from '@/lib/store';
import { STEM_LABEL, STEM_ORDER, font, themed, night as studio, nightStem as stem } from '@/theme';
import { tr } from '@/lib/i18n';

type Panel = { kind: 'modes' | 'mixer' | 'tracks' | 'bpm' | 'key'; id: DeckId } | { kind: 'settings' } | null;
const PAD_COLORS = [stem.vocals, stem.drums, stem.bass, stem.other];

/** Hidden for the beta (lib/features.ts): an old link or a stray push goes back to the Studio. */
export default function DjScreen() {
  if (!DJ_ENABLED) return <Redirect href="/" />;
  return <DjConsole />;
}

function DjConsole() {
  const { width: W, height: H } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [panel, setPanel] = useState<Panel>(null);

  useEffect(() => {
    void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => {});
    // Start with the two newest ready tracks on the decks.
    const ready = useStore.getState().tracks.filter((t) => t.status === 'done');
    const d = useDj.getState().decks;
    if (!d.A.trackId && ready[0]) loadTrack('A', ready[0]);
    if (!d.B.trackId && ready[1]) loadTrack('B', ready[1]);
    return () => {
      closeDj();
      void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    };
  }, []);

  if (W < H) {
    return (
      <View style={[styles.root, { alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 }]}>
        <Text style={styles.wordmark}>{tr('DJ-ПУЛЬТ')}</Text>
        <Text style={[styles.note, { textAlign: 'center' }]}>{tr('Поверни телефон: пульт работает в горизонтальном режиме.')}</Text>
        <Pressable onPress={() => router.back()} style={styles.pillBtn}>
          <Text style={styles.pillText}>{tr('Закрыть')}</Text>
        </Pressable>
      </View>
    );
  }

  const left = Math.max(insets.left, 10);
  const right = Math.max(insets.right, 10);
  const top = Math.max(insets.top, 6);
  const bottom = Math.max(insets.bottom, 6);
  const innerW = W - left - right;
  const innerH = H - top - bottom;
  const TOP = 46;
  const BOTTOM = 112;
  const midH = Math.max(140, innerH - TOP - BOTTOM - 10);
  const side = 52;
  // Hella Sound layout (concept, 2026-11-26): the long volume/tempo faders run down both edges, the
  // two waves go full width on top between them, and under the waves sit the two jogs with the mask
  // (the master meter: its mouth jumps while a deck plays) between them.
  const waveW = innerW - 2 * side - 2 * 8;
  const wavesH = Math.round(Math.min(110, Math.max(64, midH * 0.4)));
  const ticksH = 12;
  const rowH = (wavesH - ticksH - 2) / 2;
  const jogRowH = midH - wavesH - 6;
  const maskW = Math.min(96, Math.max(48, jogRowH * 0.62));
  const jog = Math.max(80, Math.min(jogRowH, (waveW - maskW - 24) / 2));
  const xfW = Math.max(110, innerW - 2 * 300 - 20);
  const sideA: ViewStyle = { left: 8 };
  const sideB: ViewStyle = { right: 8 };
  const close = () => setPanel(null);

  return (
    <View style={styles.root}>
      <View style={{ position: 'absolute', left, right, top, bottom }}>
        {/* Track bar */}
        <View style={[styles.topbar, { height: TOP }]}>
          <TrackInfo id="A" onPick={() => setPanel({ kind: 'tracks', id: 'A' })} onBpm={() => setPanel({ kind: 'bpm', id: 'A' })} onKey={() => setPanel({ kind: 'key', id: 'A' })} />
          <Center onClose={() => router.back()} />
          <TrackInfo id="B" onPick={() => setPanel({ kind: 'tracks', id: 'B' })} onBpm={() => setPanel({ kind: 'bpm', id: 'B' })} onKey={() => setPanel({ kind: 'key', id: 'B' })} />
          <Pressable accessibilityRole="button" accessibilityLabel={tr('Настройки пульта')} onPress={() => setPanel({ kind: 'settings' })} style={styles.gear}>
            <Settings2 size={20} color={studio.textSecondary} />
          </Pressable>
        </View>

        {/* Decks and waveforms */}
        <View style={{ height: midH, marginTop: 5, flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
          <Side id="A" height={midH} />
          <View style={{ width: waveW, height: midH, gap: 6 }}>
            <View style={[styles.waves, { width: waveW, height: wavesH }]}>
              <DeckWaveFor id="A" width={waveW - 2} height={rowH} />
              <View style={styles.hair} />
              <BeatTicks width={waveW - 2} height={ticksH} />
              <View style={styles.hair} />
              <DeckWaveFor id="B" width={waveW - 2} height={rowH} />
              <View pointerEvents="none" style={[styles.playhead, { left: (waveW - 2) / 2 - 1 }]} />
            </View>
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <DeckJog id="A" size={jog} onBpm={() => setPanel({ kind: 'bpm', id: 'A' })} />
              <MasterMask width={maskW} />
              <DeckJog id="B" size={jog} onBpm={() => setPanel({ kind: 'bpm', id: 'B' })} />
            </View>
          </View>
          <Side id="B" height={midH} />
        </View>

        {/* Transport, crossfader, pads */}
        <View style={[styles.bottom, { height: BOTTOM }]}>
          <View style={styles.trow}>
            <Transport id="A" mixerOpen={panel?.kind === 'mixer' && panel.id === 'A'} onMixer={() => setPanel(panel?.kind === 'mixer' && panel.id === 'A' ? null : { kind: 'mixer', id: 'A' })} />
            <XF width={xfW} />
            <Transport id="B" mixerOpen={panel?.kind === 'mixer' && panel.id === 'B'} onMixer={() => setPanel(panel?.kind === 'mixer' && panel.id === 'B' ? null : { kind: 'mixer', id: 'B' })} />
          </View>
          <View style={styles.prow}>
            <Pads id="A" onMode={() => setPanel({ kind: 'modes', id: 'A' })} />
            <Pads id="B" onMode={() => setPanel({ kind: 'modes', id: 'B' })} />
          </View>
        </View>

        {panel?.kind === 'modes' && <ModesMenu id={panel.id} onClose={close} side={panel.id === 'A' ? { left: 70 } : { right: 70 }} />}
        {/* Next to its close button, not under it (user, 2026-11-28: «крестик налазит на панель»). */}
        {panel?.kind === 'mixer' && <MixerPanel id={panel.id} onClose={close} side={panel.id === 'A' ? { left: 60 } : { right: 60 }} />}
        {panel?.kind === 'tracks' && <TrackPicker id={panel.id} onClose={close} side={panel.id === 'A' ? sideA : sideB} />}
        {panel?.kind === 'bpm' && <BpmPanel id={panel.id} onClose={close} side={panel.id === 'A' ? { left: jog * 0.6 } : { right: jog * 0.6 }} />}
        {panel?.kind === 'key' && <KeyPanel id={panel.id} onClose={close} side={panel.id === 'A' ? { left: 120 } : { right: 120 }} />}
        {panel?.kind === 'settings' && <SettingsPanel onClose={close} />}
        {/* The open mixer's button stays on top as its close button. */}
        {panel?.kind === 'mixer' && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr('Закрыть микшер')}
            onPress={close}
            style={[styles.mixBtn, styles.mixOn, { position: 'absolute', bottom: BOTTOM - 4 - 46 + 0, [panel.id === 'A' ? 'left' : 'right']: 0 }]}
          >
            <X size={20} color={studio.onPrimary} strokeWidth={2.4} />
          </Pressable>
        )}
        <Toast />
      </View>
    </View>
  );
}

const SILENT = [0, 0, 0, 0, 0];

/** The mask between the jogs: its mouth is the master meter, jumping only while a deck plays. */
function MasterMask({ width }: { width: number }) {
  const playing = useDj((s) => s.decks.A.playing || s.decks.B.playing);
  const bpm = useDj((s) => (s.decks.A.playing ? s.decks.A : s.decks.B.playing ? s.decks.B : null));
  const a = useTrack(bpm?.trackId ?? null);
  return (
    <View style={{ alignItems: 'center', gap: 2 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Mask color={studio.textPrimary} width={width} cable={false} live={playing} bpm={bpm ? liveBpm(bpm, a) : null} levels={playing ? undefined : SILENT} />
      <Text style={styles.masterLabel}>{tr('МАСТЕР')}</Text>
    </View>
  );
}

function DeckJog({ id, size, onBpm }: { id: DeckId; size: number; onBpm: () => void }) {
  const deck = useDj((s) => s.decks[id]);
  const track = useTrack(deck.trackId);
  return <Jog id={id} size={size} deck={deck} track={track} onBpm={onBpm} />;
}

function DeckWaveFor({ id, width, height }: { id: DeckId; width: number; height: number }) {
  const deck = useDj((s) => s.decks[id]);
  const track = useTrack(deck.trackId);
  return <DeckWave id={id} width={width} height={height} deck={deck} track={track} />;
}

function TrackInfo({ id, onPick, onBpm, onKey }: { id: DeckId; onPick: () => void; onBpm: () => void; onKey: () => void }) {
  const deck = useDj((s) => s.decks[id]);
  const other = useDj((s) => s.decks[id === 'A' ? 'B' : 'A']);
  const track = useTrack(deck.trackId);
  const otrack = useTrack(other.trackId);
  const k = liveKey(deck, track);
  const ok = liveKey(other, otrack);
  const match = !!k && !!ok && compatible(k, ok);
  const bpm = liveBpm(deck, track);
  const flip = id === 'B';
  const incomingId = useDj((s) => s.incoming[id]);
  const incoming = useStore((s) => (incomingId ? s.tracks.find((t) => t.id === incomingId) : undefined));
  const nums = (
    <View style={styles.tnums}>
      <Text style={styles.mono}>{fmtTime(deck.duration || track?.duration || 0)}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={tr('Тональность деки {id}', { id })} onPress={onKey} hitSlop={6} style={[styles.keyChip, match && styles.keyOk]}>
        <Text style={[styles.mono, { color: studio.textPrimary }]}>{k ? camelotLabel(k) : '—'}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={tr('BPM деки {id}', { id })} onPress={onBpm} hitSlop={6} style={styles.bpmChip}>
        <Text style={styles.bpmText}>{bpm ? bpm.toFixed(Math.abs(deck.rate - 1) < 1e-4 && deck.mul === 1 ? 0 : 1) : '—'}</Text>
        <Text style={[styles.mono, { fontSize: 9 }]}>BPM</Text>
      </Pressable>
    </View>
  );
  return (
    <View style={[styles.tinfo, flip && { flexDirection: 'row-reverse' }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={tr('Выбрать трек на деку {id}', { id })} onPress={onPick}>
        <Cover track={track} size={36} />
        <View style={[styles.pickDot, flip ? { left: -3 } : { right: -3 }]}>
          <ChevronDown size={10} color={studio.onPrimary} strokeWidth={3} />
        </View>
      </Pressable>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8 }, flip && { flexDirection: 'row-reverse' }]}>
          <Pressable onPress={onPick} style={{ flexShrink: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={[styles.ttitle, flip && { textAlign: 'right' }]}>
              {track?.title ?? tr('Выбрать трек')}
            </Text>
          </Pressable>
          {nums}
        </View>
        {incoming ? (
          <Text numberOfLines={1} style={[styles.mono, flip && { textAlign: 'right' }]}>
            {tr('Разделяю «{title}»: {1}%, ляжет на деку {id}', { title: incoming.title, 1: Math.round(incoming.progress * 100), id })}
          </Text>
        ) : track ? (
          <OverviewFor id={id} />
        ) : (
          <View style={{ height: 12 }} />
        )}
      </View>
    </View>
  );
}

function OverviewFor({ id }: { id: DeckId }) {
  const deck = useDj((s) => s.decks[id]);
  const [w, setW] = useState(0);
  return (
    <View style={{ height: 12 }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 && <Overview id={id} width={w} height={12} deck={deck} />}
    </View>
  );
}

function Center({ onClose }: { onClose: () => void }) {
  const rec = useDj((s) => s.recStart);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [rec]);
  return (
    <View style={styles.center}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Закрыть пульт')} onPress={onClose} hitSlop={8} style={styles.closeBtn}>
          <X size={14} color={studio.textPrimary} />
        </Pressable>
        <Wordmark size={16} style={{ color: studio.textPrimary }} />
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={tr('Запись сета')} onPress={toggleRecord} style={[styles.rec, !!rec && styles.recOn]}>
        <View style={[styles.recDot, !!rec && { backgroundColor: '#E3262B' }]} />
        <Text style={[styles.mono, { fontSize: 10, color: rec ? studio.textStrong : studio.textSecondary }]}>
          {rec ? `REC ${fmtTime(Math.max(0, now - rec) / 1000)}` : tr('ЗАПИСЬ')}
        </Text>
      </Pressable>
    </View>
  );
}

function Side({ id, height }: { id: DeckId; height: number }) {
  const deck = useDj((s) => s.decks[id]);
  const bpmMode = deck.fMode === 'bpm';
  const value = bpmMode ? 0.5 + (deck.rate - 1) / (2 * PITCH_RANGE) : deck.vol;
  return (
    <View style={{ width: 52, height, alignItems: 'center', gap: 6 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={bpmMode ? tr('Фейдер двигает темп, переключить на громкость') : tr('Фейдер двигает громкость, переключить на темп')}
        onPress={() => setDeckUi(id, { fMode: bpmMode ? 'vol' : 'bpm' })}
        style={styles.vb}
      >
        <Text style={[styles.vbText, !bpmMode && { color: studio.textStrong }]}>{tr('ГРОМК')}</Text>
        <Text style={[styles.vbText, bpmMode && { color: studio.textStrong }]}>{tr('ТЕМП')}</Text>
      </Pressable>
      <DjFader
        key={deck.fMode}
        height={height - 36 - 30 - 12}
        center={bpmMode}
        value={Math.max(0, Math.min(1, value))}
        onChange={(v) => (bpmMode ? setRate(id, 1 + (v - 0.5) * 2 * PITCH_RANGE) : setVol(id, v))}
      />
      <View style={{ flexDirection: 'row', gap: 2 }}>
        {[
          ['−', 0.94],
          ['+', 1.06],
        ].map(([l, f]) => (
          <Pressable
            key={l}
            accessibilityRole="button"
            accessibilityLabel={f === 0.94 ? tr('Притормозить') : tr('Подтолкнуть')}
            onPressIn={() => bend(id, f as number)}
            onPressOut={() => bend(id, 1)}
            style={({ pressed }) => [styles.nudge, pressed && { backgroundColor: 'rgba(255,255,255,0.16)' }]}
          >
            <Text style={styles.nudgeText}>{l}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Transport({ id, onMixer, mixerOpen }: { id: DeckId; onMixer: () => void; mixerOpen: boolean }) {
  const deck = useDj((s) => s.decks[id]);
  const flip = id === 'B';
  const items = [
    <Pressable key="mix" accessibilityRole="button" accessibilityLabel={tr('Микшер деки {id}', { id })} onPress={onMixer} style={[styles.mixBtn, mixerOpen && { opacity: 0 }]}>
      <SlidersVertical size={20} color={studio.textPrimary} />
    </Pressable>,
    <Pressable
      key="play"
      accessibilityRole="button"
      accessibilityLabel={deck.playing ? tr('Пауза деки {id}', { id }) : tr('Играть деку {id}', { id })}
      onPressIn={() => togglePlay(id)}
      style={[styles.rb, styles.play, deck.playing && styles.playOn]}
    >
      {deck.playing ? (
        <View style={{ flexDirection: 'row', gap: 4 }}>
          <View style={styles.bar} />
          <View style={styles.bar} />
        </View>
      ) : (
        <View style={styles.tri} />
      )}
    </Pressable>,
    <Pressable
      key="cue"
      accessibilityRole="button"
      accessibilityLabel={tr('CUE деки {id}', { id })}
      accessibilityHint={tr('Держи, чтобы послушать с точки CUE')}
      onPressIn={() => cueDown(id)}
      onPressOut={() => cueUp(id)}
      style={({ pressed }) => [styles.rb, pressed && styles.lit]}
    >
      <Text style={styles.rbText}>CUE</Text>
    </Pressable>,
    <Pressable key="sync" accessibilityRole="button" accessibilityLabel={tr('SYNC деки {id}', { id })} onPressIn={() => sync(id)} style={[styles.rb, deck.synced && styles.lit]}>
      <Text style={[styles.rbText, deck.synced && { color: studio.textStrong }]}>SYNC</Text>
    </Pressable>,
    <View key="loop" style={styles.loopctl}>
      <Pressable accessibilityRole="button" accessibilityLabel={tr('Луп короче')} onPress={() => resizeLoop(id, -1)} hitSlop={4} style={styles.arr}>
        <Text style={styles.arrText}>‹</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={deck.loop ? tr('Выключить луп') : tr('Луп {loopBeats} долей', { loopBeats: deck.loopBeats })}
        onPress={() => setLoop(id, deck.loop ? null : deck.loopBeats)}
        style={[styles.lc, deck.loop && styles.lcOn]}
      >
        <Repeat size={13} color={deck.loop ? studio.onPrimary : studio.textPrimary} />
        <Text style={[styles.lcText, deck.loop && { color: studio.onPrimary }]}>{deck.loop ? deck.loop.beats : deck.loopBeats}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={tr('Луп длиннее')} onPress={() => resizeLoop(id, 1)} hitSlop={4} style={styles.arr}>
        <Text style={styles.arrText}>›</Text>
      </Pressable>
    </View>,
  ];
  return <View style={styles.grp}>{flip ? items.reverse() : items}</View>;
}

function XF({ width }: { width: number }) {
  const xf = useDj((s) => s.xf);
  return <Crossfader width={width} value={xf} onChange={setXf} />;
}

function Pads({ id, onMode }: { id: DeckId; onMode: () => void }) {
  const deck = useDj((s) => s.decks[id]);
  const mode = MODES.find((m) => m.id === deck.padMode)!;
  const flip = id === 'B';
  const pads = [0, 1, 2, 3].map((i) => {
    let label = '';
    let sub = '';
    let on = false;
    switch (deck.padMode) {
      case 'cues': {
        const c = deck.cues[i];
        on = c != null;
        label = c != null ? fmtTime(c) : '';
        sub = c != null ? '' : tr('пусто');
        break;
      }
      case 'stems':
        on = deck.stems[STEM_ORDER[i]];
        sub = STEM_LABEL[STEM_ORDER[i]];
        break;
      case 'sampler':
        sub = tr(SAMPLE_NAMES[i]);
        break;
      case 'auto':
        on = deck.loop?.beats === AUTO_LOOPS[i];
        label = String(AUTO_LOOPS[i]);
        sub = AUTO_LOOPS[i] < 5 ? tr('доли') : tr('долей');
        break;
      case 'roll':
        on = deck.roll === i;
        label = ROLLS[i].label;
        sub = tr('держи');
        break;
      case 'fx':
        on = deck.fxHeld === i || (i === 3 && deck.braking);
        sub = tr(PAD_FX[i]);
        break;
    }
    const color = PAD_COLORS[i];
    const dimset = deck.padMode !== 'cues' && !on;
    const erasable = deck.padMode === 'cues' && deck.cues[i] != null;
    return (
      <View key={i}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tr('Пэд {0}: {1}', { 0: i + 1, 1: [label, sub].filter(Boolean).join(' ') })}
          onPressIn={() => padDown(id, i)}
          onPressOut={() => padUp(id, i)}
          onLongPress={() => deck.padMode === 'cues' && deck.cues[i] != null && clearCue(id, i)}
          delayLongPress={600}
          style={({ pressed }) => [
            styles.pad,
            on && { borderColor: color + 'B3', backgroundColor: color + '42' },
            dimset && { borderColor: color + '66' },
            pressed && { backgroundColor: color + '99', transform: [{ scale: 0.95 }] },
          ]}
        >
          {label ? <Text style={[styles.padText, on && { color: studio.textStrong }]}>{label}</Text> : null}
          {sub ? <Text style={[styles.padSub, dimset && { color }, on && { color: studio.textStrong }]}>{sub}</Text> : null}
        </Pressable>
        {erasable && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr('Стереть метку {0}', { 0: i + 1 })}
            onPress={() => clearCue(id, i)}
            hitSlop={8}
            style={styles.padX}
          >
            <X size={9} color={studio.textPrimary} strokeWidth={3} />
          </Pressable>
        )}
      </View>
    );
  });
  const modeBtn = (
    <Pressable key="mode" accessibilityRole="button" accessibilityLabel={tr('Режим пэдов: {name}', { name: mode.name })} onPress={onMode} style={styles.mode}>
      <Text style={styles.modeTop}>{tr('ПЭДЫ')}</Text>
      <Text style={styles.modeName}>{mode.short}</Text>
    </Pressable>
  );
  return <View style={styles.pads}>{flip ? [...pads, modeBtn] : [modeBtn, ...pads]}</View>;
}

function Toast() {
  const toast = useDj((s) => s.toast);
  // The toast hides itself 1.9 s after it was raised; a newer toast has a newer stamp and shows again.
  const [hidden, setHidden] = useState(0);
  useEffect(() => {
    if (!toast) return;
    const at = toast.at;
    const t = setTimeout(() => setHidden(at), 1900);
    return () => clearTimeout(t);
  }, [toast]);
  const shown = toast && toast.at !== hidden ? toast.text : null;
  if (!shown) return null;
  return (
    <View pointerEvents="none" style={styles.toast}>
      <Text style={styles.toastText}>{shown}</Text>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: studio.backgroundBody },
  note: { ...font.regular, fontSize: 14, lineHeight: 20, color: studio.textSecondary },
  pillBtn: { height: 44, paddingHorizontal: 22, borderRadius: 22, backgroundColor: studio.primary, justifyContent: 'center' },
  pillText: { ...font.display, fontSize: 13, letterSpacing: 2, color: studio.onPrimary },
  topbar: { flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: studio.hairline, paddingBottom: 4 },
  tinfo: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
  ttitle: { ...font.display, fontSize: 14, letterSpacing: 1, textTransform: 'uppercase', color: studio.textStrong },
  tnums: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 'auto' },
  mono: { ...font.mono, fontSize: 11, color: studio.textSecondary, fontVariant: ['tabular-nums'] },
  keyChip: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, borderWidth: 1, borderColor: studio.outline },
  keyOk: { borderColor: 'rgba(255,255,255,0.6)', backgroundColor: 'rgba(255,255,255,0.1)' },
  bpmChip: { flexDirection: 'row', alignItems: 'baseline', gap: 3 },
  bpmText: { ...font.numeric, fontSize: 15, color: studio.textPrimary, fontVariant: ['tabular-nums'] },
  pickDot: { position: 'absolute', bottom: -3, width: 14, height: 14, borderRadius: 7, backgroundColor: studio.primary, alignItems: 'center', justifyContent: 'center' },
  center: { width: 130, alignItems: 'center', gap: 4 },
  wordmark: { ...font.display, fontSize: 15, letterSpacing: 3, color: studio.textStrong },
  closeBtn: { width: 22, height: 22, borderRadius: 11, borderWidth: 1, borderColor: studio.outline, alignItems: 'center', justifyContent: 'center' },
  rec: { height: 20, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1, borderColor: studio.outline },
  recOn: { borderColor: studio.red },
  recDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: studio.textMuted },
  gear: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  waves: { borderRadius: 8, overflow: 'hidden', backgroundColor: '#0E0E0E', borderWidth: 1, borderColor: studio.hairline },
  hair: { height: 1, backgroundColor: studio.hairline },
  playhead: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: studio.textStrong },
  masterLabel: { ...font.display, fontSize: 9, letterSpacing: 2, color: studio.textSecondary },
  vb: { width: 50, height: 34, borderRadius: 12, backgroundColor: '#161616', borderWidth: 1, borderColor: studio.hairline, alignItems: 'center', justifyContent: 'center' },
  vbText: { ...font.display, fontSize: 10, letterSpacing: 1, lineHeight: 13, color: studio.textMuted },
  nudge: { width: 25, height: 26, borderRadius: 8, backgroundColor: '#161616', borderWidth: 1, borderColor: studio.hairline, alignItems: 'center', justifyContent: 'center' },
  nudgeText: { ...font.semibold, fontSize: 16, color: studio.textPrimary },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, gap: 8, justifyContent: 'flex-end' },
  trow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  prow: { flexDirection: 'row', justifyContent: 'space-between' },
  grp: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rb: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#161616', borderWidth: 1, borderColor: studio.outline, alignItems: 'center', justifyContent: 'center' },
  rbText: { ...font.display, fontSize: 11, letterSpacing: 1.2, color: studio.textPrimary },
  lit: { borderColor: studio.textPrimary, backgroundColor: 'rgba(237,235,230,0.14)' },
  play: { backgroundColor: studio.primary, borderColor: 'transparent' },
  playOn: {},
  tri: { width: 0, height: 0, marginLeft: 3, borderTopWidth: 8, borderBottomWidth: 8, borderLeftWidth: 13, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: studio.onPrimary },
  bar: { width: 4, height: 15, borderRadius: 1, backgroundColor: studio.onPrimary },
  mixBtn: { width: 50, height: 44, borderRadius: 16, backgroundColor: 'rgba(168,184,222,0.17)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  mixOn: { backgroundColor: studio.primary, borderColor: 'transparent' },
  loopctl: { height: 44, flexDirection: 'row', alignItems: 'center', borderRadius: 22, backgroundColor: '#161616', borderWidth: 1, borderColor: studio.outline, paddingHorizontal: 2 },
  arr: { width: 20, height: 40, alignItems: 'center', justifyContent: 'center' },
  arrText: { ...font.semibold, fontSize: 18, color: studio.textSecondary },
  lc: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', gap: 1 },
  lcOn: { backgroundColor: studio.primary },
  lcText: { fontFamily: 'JetBrainsMono_600SemiBold', fontSize: 12, color: studio.textPrimary, lineHeight: 14 },
  pads: { flexDirection: 'row', gap: 6, padding: 4, borderRadius: 8, borderWidth: 1, borderColor: studio.hairline, backgroundColor: '#0E0E0E' },
  mode: { width: 58, height: 46, borderRadius: 6, backgroundColor: '#161616', borderWidth: 1, borderColor: studio.hairline, alignItems: 'center', justifyContent: 'center' },
  modeTop: { ...font.display, fontSize: 9, letterSpacing: 1.2, color: studio.textSecondary },
  modeName: { ...font.display, fontSize: 9.5, letterSpacing: 0.8, color: studio.textStrong },
  pad: { width: 56, height: 46, borderRadius: 6, borderWidth: 1.5, borderColor: studio.hairline, backgroundColor: '#121212', alignItems: 'center', justifyContent: 'center', gap: 1 },
  padX: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
    backgroundColor: 'rgba(5,5,7,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  padText: { fontFamily: 'JetBrainsMono_600SemiBold', fontSize: 11.5, color: studio.textMuted, fontVariant: ['tabular-nums'] },
  padSub: { ...font.semibold, fontSize: 8.5, letterSpacing: 0.4, textTransform: 'uppercase', color: studio.textMuted },
  toast: { position: 'absolute', top: 52, alignSelf: 'center', paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, backgroundColor: studio.primary },
  toastText: { ...font.semibold, fontSize: 12, color: studio.onPrimary },
}));
