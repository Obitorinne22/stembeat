// Pro: one still full screen (no scrolling): the record with the logo slot, what you get, the plans
// (year first, with the trial), one big button. Opened from the «Pro»
// pill, the profile, and when a Free limit is hit (the reason is said at the top).
import { router, useLocalSearchParams } from 'expo-router';
import { Check, X } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass, glass } from '@/components/Glass';
import { useTopInset } from '@/components/useTopInset';
import { IconButton, PillButton } from '@/components/ui';
import { Vinyl } from '@/components/Vinyl';
import { FREE_PER_WEEK, nextFreeAt, setPlan, type ProReason } from '@/lib/pro';
import { buy, PLANS, restore, TRIAL_DAYS, type PlanId } from '@/lib/purchases';
import { useStore } from '@/lib/store';
import { GUTTER, spacing, stem, studio, type } from '@/theme';

const FULL = { vocals: 1, drums: 1, bass: 1, other: 1 };

const PERKS = [
  { title: 'Без лимита треков', sub: `В Free ${FREE_PER_WEEK} новых трека в неделю` },
  { title: 'WAV без сжатия', sub: 'Для сведения, сцены и студии' },
  { title: 'Всё из Free', sub: 'Пресеты, Пульт, Темп, Тон, Луп, Метроном, Эффекты, Сцена' },
];

const REASONS: Record<ProReason, (next: number | null) => string> = {
  limit: (next) =>
    `${FREE_PER_WEEK} трека на этой неделе уже разложены.${
      next ? ` Следующий бесплатный: ${new Date(next).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}.` : ''
    }`,
  wav: () => 'WAV без сжатия есть в Pro. MP3 можно сохранить и в Free.',
  profile: () => '',
  header: () => '',
};

export default function ProScreen() {
  const { reason } = useLocalSearchParams<{ reason?: ProReason }>();
  const top = useTopInset();
  const bottom = useSafeAreaInsets().bottom;
  const { height } = useWindowDimensions();
  const plan = useStore((s) => s.plan);
  const [pick, setPick] = useState<PlanId>('year');
  const [busy, setBusy] = useState(false);
  const why = reason && REASONS[reason] ? REASONS[reason](nextFreeAt()) : '';
  const chosen = PLANS.find((p) => p.id === pick)!;
  // Everything has to fit one screen: shorter phones get a smaller record and no perk subtitles.
  const compact = height < 760;
  const disc = Math.round(Math.min(150, height * (compact ? 0.13 : 0.16)));

  const go = async () => {
    setBusy(true);
    try {
      if (await buy(pick)) router.back();
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.screen, { paddingTop: top + spacing[2], paddingBottom: Math.max(bottom, spacing[3]) }]}>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
        <IconButton label="Закрыть" onPress={() => router.back()}>
          <X size={18} color={studio.textPrimary} />
        </IconButton>
      </View>

      {/* Record with the logo slot on its label; takes the free height so the screen never scrolls. */}
      <View style={styles.hero}>
        <View style={{ width: disc, height: disc, alignItems: 'center', justifyContent: 'center' }}>
          <Vinyl size={disc} mix={FULL} playing />
          <View pointerEvents="none" style={[styles.labelSlot, { width: disc * 0.38, height: disc * 0.38, borderRadius: disc * 0.19 }]}>
            <Text style={[type.label, { fontSize: 8, color: '#FFFFFF73' }]}>ЛОГО</Text>
          </View>
        </View>
        <Text style={[type.display, { fontSize: compact ? 34 : 40, lineHeight: compact ? 38 : 44, textAlign: 'center' }]}>
          STEMBEAT PRO
        </Text>
        {why ? (
          <Text style={[type.caption, { textAlign: 'center', color: stem.drums }]}>{why}</Text>
        ) : (
          <Text style={[type.caption, { textAlign: 'center' }]}>Всё, чтобы делать биты и минусы без оглядки.</Text>
        )}
      </View>

      {plan === 'pro' ? (
        <View style={{ gap: spacing[3] }}>
          <Glass strong glow style={styles.active}>
            <Text style={[type.title, { fontSize: 22 }]}>Pro уже включён</Text>
            <Text style={[type.caption, { textAlign: 'center' }]}>Спасибо! Все возможности открыты.</Text>
            {__DEV__ ? (
              <PillButton label="Вернуть Free (для теста)" variant="outline" small onPress={() => setPlan('free')} />
            ) : null}
          </Glass>
          <PillButton label="Готово" variant="solid" onPress={() => router.back()} style={{ minHeight: 52 }} />
        </View>
      ) : (
        <View style={{ gap: compact ? 10 : 14 }}>
          <View style={{ gap: compact ? 8 : 10 }}>
            {PERKS.map((p) => (
              <View key={p.title} style={styles.perk}>
                <View style={styles.tick}>
                  <Check size={13} color={studio.onPrimary} strokeWidth={3} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[type.bodyStrong, { fontSize: 15 }]}>{p.title}</Text>
                  {!compact && <Text style={[type.caption, { fontSize: 12 }]}>{p.sub}</Text>}
                </View>
              </View>
            ))}
          </View>

          <View style={{ gap: 8, marginTop: 6 }}>
            {PLANS.map((p) => {
              const on = p.id === pick;
              return (
                <Pressable
                  key={p.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`${p.title}, ${p.price} ${p.per}`}
                  onPress={() => setPick(p.id)}
                  style={[styles.plan, compact && { paddingVertical: 11 }, on && styles.planOn]}
                >
                  <View style={[styles.radio, on && styles.radioOn]} />
                  <View style={{ flex: 1 }}>
                    <Text style={[type.bodyStrong, { fontSize: 16 }]}>{p.title}</Text>
                    {p.note ? <Text style={[type.caption, { fontSize: 12 }]}>{p.note}</Text> : null}
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[type.num, { fontSize: 16 }]}>{p.price}</Text>
                    <Text style={[type.caption, { fontSize: 11 }]}>{p.per}</Text>
                  </View>
                  {p.badge ? (
                    <View style={styles.badge}>
                      <Text style={styles.badgeText}>{p.badge}</Text>
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>

          <PillButton
            label={busy ? 'Подожди…' : pick === 'year' ? `Попробовать ${TRIAL_DAYS} дней бесплатно` : `Оформить за ${chosen.price}`}
            variant="solid"
            onPress={go}
            disabled={busy}
            style={{ minHeight: 52 }}
          />
          <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Text style={[type.caption, { fontSize: 11, textAlign: 'center' }]}>
              {pick === 'year' ? `Потом ${chosen.price} в год. ` : ''}Отмена в любой момент.
            </Text>
            <Pressable accessibilityRole="button" onPress={restore} hitSlop={8}>
              <Text style={[type.caption, { fontSize: 11, textDecorationLine: 'underline' }]}>Восстановить покупки</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: studio.backgroundBody, paddingHorizontal: GUTTER, gap: spacing[2] },
  hero: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 0 },
  labelSlot: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: studio.backgroundBody,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#FFFFFF59',
  },
  active: { borderRadius: 22, padding: 18, gap: 8, alignItems: 'center' },
  perk: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tick: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: studio.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plan: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: glass.border,
    backgroundColor: glass.fill,
  },
  planOn: { borderColor: studio.textPrimary, borderWidth: 1.5 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: studio.textSecondary },
  radioOn: { borderWidth: 6, borderColor: studio.textPrimary },
  badge: {
    position: 'absolute',
    top: -9,
    right: 16,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    backgroundColor: stem.drums,
  },
  badgeText: { fontFamily: 'Manrope_700Bold', fontSize: 11, color: '#000' },
});
