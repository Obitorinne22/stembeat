// Pro: one still full screen (no scrolling): the Hella Sound mask, what you get, the plans
// (year first, with the trial), one big button. Opened from the «Pro»
// pill, the profile, and when a Free limit is hit (the reason is said at the top).
import { router, useLocalSearchParams } from 'expo-router';
import { Check, X } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass, glass } from '@/components/Glass';
import { useTopInset } from '@/components/useTopInset';
import { Mask } from '@/components/Mask';
import { IconButton, PillButton, Tape } from '@/components/ui';
import { Wordmark } from '@/components/Wordmark';
import { DJ_ENABLED } from '@/lib/features';
import { FREE_PER_DAY, nextFreeAt, setPlan, wantPro, type ProReason } from '@/lib/pro';
import { buy, PLANS, purchasesReady, restore, TRIAL_DAYS, type PlanId } from '@/lib/purchases';
import { useStore } from '@/lib/store';
import { GUTTER, spacing, studio, type, font, themed } from '@/theme';
import { locale, tr } from '@/lib/i18n';


const PERKS = [
  { get title() { return tr('Без лимита треков'); }, get sub() { return tr('В Free {FREE_PER_DAY} новых трека в сутки', { FREE_PER_DAY }); } },
  ...(DJ_ENABLED ? [{ get title() { return tr('Сеты любой длины'); }, get sub() { return tr('В Free запись сета до 10 минут'); } }] : []),
  { get title() { return tr('Видео без логотипа'); }, get sub() { return tr('Для TikTok и Reels, в Free с надписью HELLA SOUND'); } },
  { get title() { return tr('WAV без сжатия'); }, get sub() { return tr('В Free дорожки и миксы сохраняются в MP3'); } },
];

const REASONS: Record<ProReason, (next: number | null) => string> = {
  limit: (next) =>
    tr('Лимит на сегодня исчерпан: {FREE_PER_DAY} трека в сутки бесплатно.{1}', { FREE_PER_DAY, 1: next ? tr(' Следующий бесплатный: {0}.', { 0: new Date(next).toLocaleString(locale(), { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'long' }) }) : '' }),
  wav: () => tr('WAV без сжатия есть в Pro. MP3 можно сохранить и в Free.'),
  set: () => tr('В Free сет записывается до 10 минут. Он уже сохранён, а в Pro длина любая.'),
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
  // Pro is not on sale yet (no store products): the screen says «Pro скоро» and counts who wants it.
  const soon = !purchasesReady();
  const source: ProReason | 'pro' = reason && REASONS[reason] ? reason : 'pro';
  const wanted = useStore((s) => (s.proInterest ?? []).includes(source));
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
        <IconButton label={tr('Закрыть')} onPress={() => router.back()}>
          <X size={18} color={studio.textPrimary} />
        </IconButton>
      </View>

      {/* Record with the logo slot on its label; takes the free height so the screen never scrolls. */}
      <View style={styles.hero}>
        <View style={{ height: disc, alignItems: 'center', justifyContent: 'center' }}>
          <Mask width={disc * 0.62} live />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Wordmark size={compact ? 34 : 40} />
          <Tape label="Pro" dark size={compact ? 16 : 18} />
        </View>
        {why ? (
          <Text style={[type.caption, { textAlign: 'center', color: studio.red }]}>{why}</Text>
        ) : (
          <Text style={[type.caption, { textAlign: 'center' }]}>{tr('Всё, чтобы делать биты и минусы без оглядки.')}</Text>
        )}
      </View>

      {plan === 'pro' ? (
        <View style={{ gap: spacing[3] }}>
          <Glass strong glow style={styles.active}>
            <Text style={[type.title, { fontSize: 22 }]}>{tr('Pro уже включён')}</Text>
            <Text style={[type.caption, { textAlign: 'center' }]}>{tr('Спасибо! Все возможности открыты.')}</Text>
            {__DEV__ ? (
              <PillButton label={tr('Вернуть Free (для теста)')} variant="outline" small onPress={() => setPlan('free', false)} />
            ) : null}
          </Glass>
          <PillButton label={tr('Готово')} variant="solid" onPress={() => router.back()} style={{ minHeight: 52 }} />
        </View>
      ) : soon ? (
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
          <Glass strong style={styles.active}>
            <Text style={[type.title, { fontSize: 22 }]}>{tr('Pro скоро')}</Text>
            <Text style={[type.caption, { textAlign: 'center' }]}>
              {wanted
                ? tr('Записали. Как только Pro появится, он будет здесь.')
                : tr('Подписку ещё готовим. Нажми «Хочу Pro», чтобы мы знали, что она нужна.')}
            </Text>
          </Glass>
          <PillButton
            label={wanted ? tr('Записали, спасибо') : tr('Хочу Pro')}
            variant="solid"
            disabled={wanted}
            onPress={() => void wantPro(source)}
            style={{ minHeight: 52 }}
          />
          <PillButton label={tr('Понятно')} variant="outline" small onPress={() => router.back()} />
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
            label={busy ? tr('Подожди…') : pick === 'year' ? tr('Попробовать {TRIAL_DAYS} дней бесплатно', { TRIAL_DAYS }) : tr('Оформить за {price}', { price: chosen.price })}
            variant="solid"
            onPress={go}
            disabled={busy}
            style={{ minHeight: 52 }}
          />
          <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Text style={[type.caption, { fontSize: 11, textAlign: 'center' }]}>
              {pick === 'year' ? tr('Потом {price} в год. ', { price: chosen.price }) : ''}{tr('Отмена в любой момент.')}
            </Text>
            <Pressable accessibilityRole="button" onPress={restore} hitSlop={8}>
              <Text style={[type.caption, { fontSize: 11, textDecorationLine: 'underline' }]}>{tr('Восстановить покупки')}</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  screen: { flex: 1, backgroundColor: studio.backgroundBody, paddingHorizontal: GUTTER, gap: spacing[2] },
  hero: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 0 },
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
    paddingHorizontal: 8,
    paddingVertical: 2,
    backgroundColor: studio.primary,
    transform: [{ rotate: '-3deg' }],
  },
  badgeText: { ...font.bold, fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase', color: studio.onPrimary },
}));
