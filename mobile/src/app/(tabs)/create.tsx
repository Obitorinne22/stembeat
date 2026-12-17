import { router } from 'expo-router';
import { ArrowRight, Disc3, Mic2, Music2 } from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ProfileButton } from '@/components/AppHeader';
import { BOTTOM_SPACE } from '@/components/TabBar';
import { Wordmark } from '@/components/Wordmark';
import { pickAndProcess } from '@/lib/upload';
import { useStore } from '@/lib/store';
import { timeAgo } from '@/lib/format';
import { GUTTER, spacing, studio } from '@/theme';

/**
 * First-run Create experiment.
 *
 * The primary job is intentionally singular: choose a source and make a beat.
 * Recording is offered after the first result on the existing Track screen.
 * Advanced Studio remains reachable but is not a prerequisite.
 */
export default function CreateScreen() {
  const tracks = useStore((s) => s.tracks);
  const latest = tracks[0];

  const openLatest = () => {
    if (!latest) return;
    if (latest.status === 'done') {
      router.push({ pathname: '/track/[id]', params: { id: latest.id } });
    } else {
      router.push({ pathname: '/processing/[id]', params: { id: latest.id } });
    }
  };

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Wordmark size={22} />
          <ProfileButton />
        </View>

        <View style={styles.hero}>
          <Text style={styles.eyebrow}>HELLA SOUND · CREATE</Text>
          <Text accessibilityRole="header" style={styles.title}>Сделай из песни{ '\n' }что-то своё.</Text>
          <Text style={styles.subtitle}>
            Получи бит из любимого трека. Запиши свой голос. Отправь результат.
          </Text>

          <View style={styles.art} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={styles.recordOuter}>
              <View style={styles.recordGroove}>
                <View style={styles.recordLabel}>
                  <Disc3 size={54} color={studio.textPrimary} strokeWidth={1.2} />
                  <View style={styles.recordDot} />
                </View>
              </View>
            </View>
            <View style={styles.wave}>
              {[12, 22, 34, 18, 42, 26, 48, 20, 36, 14, 28, 44, 18, 32, 12].map((h, i) => (
                <View key={i} style={[styles.waveBar, { height: h }]} />
              ))}
            </View>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Выбрать песню и создать бит"
            accessibilityHint="Выбери аудиофайл или видео. HellaSound подготовит инструментальную версию."
            onPress={() => { void pickAndProcess('beat'); }}
            style={({ pressed }) => [styles.primary, pressed && styles.pressed]}
          >
            <Music2 size={20} color={studio.onPrimary} />
            <Text style={styles.primaryText}>Выбрать песню</Text>
            <ArrowRight size={19} color={studio.onPrimary} />
          </Pressable>
          <Text style={styles.helper}>Аудио или видео · MP3, M4A, WAV и другие форматы</Text>
        </View>

        <View style={styles.steps}>
          <Text style={styles.sectionTitle}>Три шага до своей записи</Text>
          <View style={styles.step}>
            <View style={styles.stepIcon}><Music2 size={19} color={studio.textPrimary} /></View>
            <View style={styles.stepCopy}>
              <Text style={styles.stepTitle}>Создай бит</Text>
              <Text style={styles.stepSub}>Уберём оригинальный вокал и оставим музыку.</Text>
            </View>
            <Text style={styles.stepNumber}>01</Text>
          </View>
          <View style={styles.step}>
            <View style={styles.stepIcon}><Mic2 size={19} color={studio.textPrimary} /></View>
            <View style={styles.stepCopy}>
              <Text style={styles.stepTitle}>Запиши куплет</Text>
              <Text style={styles.stepSub}>Когда бит будет готов, нажми «Записать».</Text>
            </View>
            <Text style={styles.stepNumber}>02</Text>
          </View>
          <View style={[styles.step, styles.lastStep]}>
            <View style={styles.stepIcon}><ArrowRight size={19} color={studio.textPrimary} /></View>
            <View style={styles.stepCopy}>
              <Text style={styles.stepTitle}>Поделись результатом</Text>
              <Text style={styles.stepSub}>Сохрани запись или отправь её друзьям.</Text>
            </View>
            <Text style={styles.stepNumber}>03</Text>
          </View>
        </View>

        {latest ? (
          <Pressable
            accessibilityRole="button"
            onPress={openLatest}
            style={({ pressed }) => [styles.recent, pressed && styles.pressed]}
          >
            <View style={styles.recentArt}>
              <Disc3 size={25} color={studio.textPrimary} />
            </View>
            <View style={styles.recentCopy}>
              <Text style={styles.recentEyebrow}>ПРОДОЛЖИТЬ</Text>
              <Text numberOfLines={1} style={styles.recentTitle}>{latest.title}</Text>
              <Text style={styles.recentMeta}>
                {latest.status === 'done' ? (latest.demo ? 'Не разделён' : 'Бит готов') : latest.status === 'failed' ? 'Не удалось обработать' : 'Обработка'} · {timeAgo(latest.updatedAt)}
              </Text>
            </View>
            <ArrowRight size={18} color={studio.textSecondary} />
          </Pressable>
        ) : null}

        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/studio')}
          style={styles.advanced}
        >
          <Text style={styles.advancedText}>Нужны инструменты микширования?</Text>
          <View style={styles.advancedLink}><Text style={styles.advancedLinkText}>Открыть Студию</Text><ArrowRight size={13} color={studio.textSecondary} /></View>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: studio.backgroundBody },
  content: { paddingHorizontal: GUTTER, paddingTop: spacing[2], paddingBottom: BOTTOM_SPACE + spacing[4] },
  header: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  hero: { paddingTop: 38 },
  eyebrow: { color: studio.red, fontSize: 11, fontWeight: '700', letterSpacing: 2.2 },
  title: { marginTop: 12, color: studio.textStrong, fontSize: 37, lineHeight: 42, fontWeight: '700', letterSpacing: -1.1 },
  subtitle: { marginTop: 12, maxWidth: 320, color: studio.textSecondary, fontSize: 16, lineHeight: 23 },
  art: { height: 170, marginTop: 20, marginBottom: 22, alignItems: 'center', justifyContent: 'center' },
  recordOuter: { width: 148, height: 148, borderRadius: 74, backgroundColor: '#151515', borderWidth: 1, borderColor: '#333333', alignItems: 'center', justifyContent: 'center' },
  recordGroove: { width: 126, height: 126, borderRadius: 63, borderWidth: 1, borderColor: '#383838', alignItems: 'center', justifyContent: 'center' },
  recordLabel: { width: 76, height: 76, borderRadius: 38, backgroundColor: studio.red, alignItems: 'center', justifyContent: 'center' },
  recordDot: { position: 'absolute', width: 7, height: 7, borderRadius: 4, backgroundColor: studio.backgroundBody },
  wave: { position: 'absolute', left: 0, right: 0, bottom: 3, height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', opacity: 0.8 },
  waveBar: { width: 3, borderRadius: 2, backgroundColor: studio.textSecondary },
  primary: { minHeight: 58, paddingHorizontal: 20, borderRadius: 18, backgroundColor: studio.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  primaryText: { flex: 1, marginLeft: 12, color: studio.onPrimary, fontSize: 17, fontWeight: '700' },
  pressed: { opacity: 0.78, transform: [{ scale: 0.99 }] },
  helper: { marginTop: 10, textAlign: 'center', color: studio.textMuted, fontSize: 11, lineHeight: 16 },
  steps: { marginTop: 36 },
  sectionTitle: { marginBottom: 12, color: studio.textPrimary, fontSize: 18, fontWeight: '700' },
  step: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: studio.hairline },
  lastStep: { borderBottomWidth: 0 },
  stepIcon: { width: 40, height: 40, borderRadius: 13, backgroundColor: studio.panelRaised, alignItems: 'center', justifyContent: 'center' },
  stepCopy: { flex: 1, gap: 3 },
  stepTitle: { color: studio.textPrimary, fontSize: 14, fontWeight: '600' },
  stepSub: { color: studio.textSecondary, fontSize: 12, lineHeight: 17 },
  stepNumber: { color: studio.textMuted, fontSize: 11, fontVariant: ['tabular-nums'] },
  recent: { marginTop: 22, minHeight: 72, borderRadius: 16, backgroundColor: studio.panel, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  recentArt: { width: 46, height: 46, borderRadius: 12, backgroundColor: studio.panelRaised, alignItems: 'center', justifyContent: 'center' },
  recentCopy: { flex: 1, gap: 3 },
  recentEyebrow: { color: studio.red, fontSize: 9, letterSpacing: 1.6, fontWeight: '700' },
  recentTitle: { color: studio.textPrimary, fontSize: 14, fontWeight: '600' },
  recentMeta: { color: studio.textSecondary, fontSize: 11 },
  advanced: { marginTop: 28, paddingVertical: 14, alignItems: 'center', gap: 7 },
  advancedText: { color: studio.textMuted, fontSize: 12 },
  advancedLink: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  advancedLinkText: { color: studio.textSecondary, fontSize: 13, fontWeight: '600' },
});
