// Pro paywall, laid out by the rules the big subscription apps follow (user, 2026-12-31: «по правилам
// маркетинга, так никто не купит»):
// - a headline that sells the result, not the brand; the reason the screen opened (a Free limit) on top;
// - three benefits with icons, nothing else to read;
// - the year picked by default with its saving, its price per month and the free week;
// - a trial timeline (today / reminder / first charge), which takes the fear out of a free trial;
// - one big button that says exactly what happens, pinned at the bottom so it is always in reach;
// - the honest small print under it (price after the trial, cancel any time, restore, terms).
// While Pro is not on sale yet the same screen shows the plans as a preview and the button asks to be
// told about the launch (counted with wantPro).
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { AudioWaveform, Bell, Disc3, Infinity as InfinityIcon, LockOpen, Video, X } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass, glass } from '@/components/Glass';
import { useTopInset } from '@/components/useTopInset';
import { Logo } from '@/components/Logo';
import { IconButton, PillButton } from '@/components/ui';
import { DJ_ENABLED } from '@/lib/features';
import { FREE_PER_DAY, nextFreeAt, setPlan, wantPro, type ProReason } from '@/lib/pro';
import { buy, PLANS, purchasesReady, restore, TRIAL_DAYS, type PlanId } from '@/lib/purchases';
import { useStore } from '@/lib/store';
import { GUTTER, spacing, studio, type, font, themed } from '@/theme';
import { locale, tr } from '@/lib/i18n';

const TERMS_URL = 'https://obitorinne22.github.io/stembeat/ru/terms.html';
const PRIVACY_URL = 'https://obitorinne22.github.io/stembeat/ru/privacy.html';
const openDoc = (url: string) => () => void WebBrowser.openBrowserAsync(url);
/** The day the trial reminder comes: two days before the first charge. */
const REMIND_DAY = Math.max(1, TRIAL_DAYS - 2);

type Perk = { icon: typeof Video; title: string; sub: string };
const perks = (): Perk[] => [
  { icon: InfinityIcon, title: tr('Без лимита треков'), sub: tr('В Free {FREE_PER_DAY} новых трека в сутки', { FREE_PER_DAY }) },
  { icon: AudioWaveform, title: tr('WAV без сжатия'), sub: tr('В Free дорожки и миксы сохраняются в MP3') },
  { icon: Video, title: tr('Видео без логотипа'), sub: tr('Для TikTok и Reels, в Free с надписью bess music') },
  ...(DJ_ENABLED ? [{ icon: Disc3, title: tr('Сеты любой длины'), sub: tr('В Free запись сета до 10 минут') }] : []),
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
  const soon = !purchasesReady();
  const source: ProReason | 'pro' = reason && REASONS[reason] ? reason : 'pro';
  const wanted = useStore((s) => (s.proInterest ?? []).includes(source));
  const why = reason && REASONS[reason] ? REASONS[reason](nextFreeAt()) : '';
  const chosen = PLANS.find((p) => p.id === pick)!;
  const trial = pick === 'year';
  const compact = height < 760;

  const go = async () => {
    if (soon) return void wantPro(source);
    setBusy(true);
    try {
      if (await buy(pick)) router.back();
    } finally {
      setBusy(false);
    }
  };

  const close = (
    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: GUTTER }}>
      <IconButton label={tr('Закрыть')} onPress={() => router.back()}>
        <X size={18} color={studio.textSecondary} />
      </IconButton>
    </View>
  );

  if (plan === 'pro') {
    return (
      <View style={[styles.screen, { paddingTop: top + spacing[2], paddingBottom: Math.max(bottom, spacing[3]) }]}>
        {close}
        <View style={[styles.hero, { flex: 1, justifyContent: 'center', paddingHorizontal: GUTTER }]}>
          <Logo width={92} />
          <Text style={styles.headline}>{tr('Pro уже включён')}</Text>
          <Text style={[type.caption, { textAlign: 'center' }]}>{tr('Спасибо! Все возможности открыты.')}</Text>
          {__DEV__ ? (
            <PillButton label={tr('Вернуть Free (для теста)')} variant="outline" small onPress={() => setPlan('free', false)} />
          ) : null}
        </View>
        <View style={{ paddingHorizontal: GUTTER }}>
          <PillButton label={tr('Готово')} variant="solid" onPress={() => router.back()} style={{ minHeight: 54 }} />
        </View>
      </View>
    );
  }

  const cta = soon
    ? wanted
      ? tr('Записали, спасибо')
      : tr('Сообщить о запуске')
    : busy
      ? tr('Подожди…')
      : trial
        ? tr('Попробовать {TRIAL_DAYS} дней бесплатно', { TRIAL_DAYS })
        : tr('Оформить за {price}', { price: chosen.price });

  return (
    <View style={[styles.screen, { paddingTop: top + spacing[1] }]}>
      {close}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: GUTTER, paddingBottom: spacing[4], gap: compact ? 16 : 22 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Headline sells the result; the logo is small, the brand is not the point here. */}
        <View style={styles.hero}>
          <View style={styles.logoRow}>
            <Logo width={compact ? 46 : 54} />
            <View style={styles.proTag}>
              <Text style={styles.proTagText}>PRO</Text>
            </View>
          </View>
          <Text style={[styles.headline, compact && { fontSize: 28, lineHeight: 32 }]}>{tr('Делай биты без ограничений')}</Text>
          {why ? (
            <Text style={[type.caption, styles.why]}>{why}</Text>
          ) : (
            <Text style={[type.caption, { textAlign: 'center', fontSize: 15 }]}>{tr('Безлимитные треки, чистый WAV и видео без надписи.')}</Text>
          )}
        </View>

        <View style={{ gap: compact ? 10 : 14 }}>
          {perks().map((p) => (
            <View key={p.title} style={styles.perk}>
              <View style={styles.perkIcon}>
                <p.icon size={18} color={studio.textPrimary} strokeWidth={2} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[type.bodyStrong, { fontSize: 16 }]}>{p.title}</Text>
                <Text style={[type.caption, { fontSize: 12 }]}>{p.sub}</Text>
              </View>
            </View>
          ))}
        </View>

        {/* Year first and picked: the saving and the free week are where the eye lands. */}
        <View style={{ gap: 10 }}>
          {PLANS.map((p) => {
            const on = p.id === pick;
            return (
              <Pressable
                key={p.id}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${p.title}, ${p.price} ${p.per}${p.note ? `, ${p.note}` : ''}`}
                onPress={() => setPick(p.id)}
                style={[styles.plan, on && styles.planOn]}
              >
                <View style={[styles.radio, on && styles.radioOn]} />
                <View style={{ flex: 1 }}>
                  <Text style={[type.bodyStrong, { fontSize: 17 }]}>{p.title}</Text>
                  {p.note ? <Text style={[type.caption, { fontSize: 12 }]}>{p.note}</Text> : null}
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[type.num, { fontSize: 17 }]}>{p.price}</Text>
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

        {/* How the free week goes: no surprise charge. */}
        {trial ? (
          <Glass style={styles.timeline}>
            {[
              { icon: LockOpen, title: tr('Сегодня'), sub: tr('Всё открыто сразу') },
              { icon: Bell, title: tr('День {DAY}', { DAY: REMIND_DAY }), sub: tr('Напомним об оплате') },
              { icon: AudioWaveform, title: tr('День {TRIAL_DAYS}', { TRIAL_DAYS }), sub: tr('Первое списание') },
            ].map((s, i) => (
              <View key={i} style={styles.step}>
                <View style={[styles.stepDot, i === 0 && styles.stepDotOn]}>
                  <s.icon size={14} color={i === 0 ? studio.onPrimary : studio.textPrimary} strokeWidth={2.2} />
                </View>
                <Text style={[type.bodyStrong, { fontSize: 13, textAlign: 'center' }]}>{s.title}</Text>
                <Text style={[type.caption, { fontSize: 11, textAlign: 'center' }]}>{s.sub}</Text>
              </View>
            ))}
          </Glass>
        ) : null}
      </ScrollView>

      {/* Pinned: the one action and its honest small print. */}
      <View style={[styles.footer, { paddingBottom: Math.max(bottom, spacing[3]) }]}>
        <PillButton label={cta} variant="solid" onPress={go} disabled={busy || (soon && wanted)} style={{ minHeight: 56 }} />
        <Text style={[type.caption, styles.fine]}>
          {soon
            ? wanted
              ? tr('Записали. Как только Pro появится, он будет здесь.')
              : tr('Подписку ещё готовим. Нажми, и мы сообщим, как только её можно будет оформить.')
            : `${trial ? tr('Потом {price} в год. ', { price: chosen.price }) : ''}${tr('Отмена в любой момент.')}`}
        </Text>
        <View style={styles.links}>
          {!soon ? (
            <Pressable accessibilityRole="button" onPress={restore} hitSlop={8}>
              <Text style={styles.link}>{tr('Восстановить покупки')}</Text>
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="link" onPress={openDoc(TERMS_URL)} hitSlop={8}>
            <Text style={styles.link}>{tr('Условия')}</Text>
          </Pressable>
          <Pressable accessibilityRole="link" onPress={openDoc(PRIVACY_URL)} hitSlop={8}>
            <Text style={styles.link}>{tr('Конфиденциальность')}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  screen: { flex: 1, backgroundColor: studio.backgroundBody },
  hero: { alignItems: 'center', gap: 10 },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 4 },
  proTag: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: studio.primary },
  proTagText: { ...font.bold, fontSize: 13, letterSpacing: 1.2, color: studio.onPrimary },
  headline: { ...font.heading, fontSize: 32, lineHeight: 36, textAlign: 'center', color: studio.textStrong },
  why: { textAlign: 'center', fontSize: 14, color: studio.textPrimary },
  perk: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  perkIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: glass.fill,
    borderWidth: 1,
    borderColor: glass.border,
  },
  plan: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 15,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: glass.border,
    backgroundColor: glass.fill,
  },
  planOn: { borderColor: studio.textPrimary, borderWidth: 2 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: studio.textSecondary },
  radioOn: { borderWidth: 7, borderColor: studio.textPrimary },
  badge: {
    position: 'absolute',
    top: -10,
    right: 18,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 9,
    backgroundColor: studio.primary,
  },
  badgeText: { ...font.bold, fontSize: 12, letterSpacing: 0.4, color: studio.onPrimary },
  timeline: { flexDirection: 'row', borderRadius: 22, paddingVertical: 14, paddingHorizontal: 8 },
  step: { flex: 1, alignItems: 'center', gap: 4 },
  stepDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: glass.border,
    marginBottom: 2,
  },
  stepDotOn: { backgroundColor: studio.primary, borderColor: studio.primary },
  footer: { paddingHorizontal: GUTTER, paddingTop: spacing[3], gap: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: studio.hairline },
  fine: { fontSize: 12, textAlign: 'center' },
  links: { flexDirection: 'row', justifyContent: 'center', gap: 18 },
  link: { ...font.regular, fontSize: 12, color: studio.textSecondary, textDecorationLine: 'underline' },
}));
