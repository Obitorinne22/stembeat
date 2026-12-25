// «Текст песни» on the recording screen, in place of the wave: the verse in big type to read while
// recording. Recognised lines know when they are sung: the current one is bright, the rest dim, and
// the list keeps the current line in the upper third, like synced lyrics in music apps (tap a line to
// jump there). Typed lines have no times: they are all readable and scroll by hand.
import { Pencil } from 'lucide-react-native';
import { memo, useEffect, useMemo, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance, type StyleProp, type ViewStyle } from 'react-native';

import { currentLine, isSynced, type LyricLine } from '@/lib/lyrics';
import { seek, usePlayer } from '@/lib/player';
import { font, GUTTER, studio, themed, tint } from '@/theme';
import { tr } from '@/lib/i18n';

export const LyricsStage = memo(function LyricsStage({
  lines,
  onEdit,
  style,
}: {
  lines: LyricLine[];
  onEdit: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const synced = isSynced(lines);
  // Only the line number is taken from the player, so the list re-renders once per line.
  // Before the first sung line, the first one is lit: it is the one to get ready for.
  const cur = usePlayer((p) => (synced ? Math.max(currentLine(lines, p.position), lines.findIndex((l) => l.at != null)) : -1));
  const scroll = useRef<ScrollViewInstance>(null);
  const tops = useRef<number[]>([]);
  const height = useRef(0);

  useEffect(() => {
    if (cur < 0) return;
    const y = tops.current[cur];
    if (y == null) return;
    scroll.current?.scrollTo({ y: Math.max(0, y - height.current / 3), animated: true });
  }, [cur]);

  const empty = !lines.some((l) => l.text.trim());
  const rows = useMemo(() => lines.map((l, i) => ({ ...l, i })), [lines]);

  return (
    <View style={[styles.stage, style]} onLayout={(e) => (height.current = e.nativeEvent.layout.height)}>
      {empty ? (
        <Pressable accessibilityRole="button" onPress={onEdit} style={styles.empty}>
          <Text style={styles.emptyTitle}>{tr('Впиши слова куплета')}</Text>
          <Text style={styles.emptySub}>
            {tr('Они будут здесь крупно, чтобы читать во время записи. Или запиши дубль и нажми «Распознать текст».')}
          </Text>
        </Pressable>
      ) : (
        <ScrollView
          ref={scroll}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.list}
          accessibilityLabel={tr('Текст песни')}
        >
          {rows.map((l) => {
            const now = l.i === cur;
            const dim = synced && !now;
            return (
              <Pressable
                key={l.i}
                disabled={l.at == null}
                accessibilityRole={l.at != null ? 'button' : 'text'}
                accessibilityHint={l.at != null ? tr('Перейти к этой строке') : undefined}
                onPress={() => l.at != null && seek(l.at)}
                onLayout={(e) => (tops.current[l.i] = e.nativeEvent.layout.y)}
              >
                <Text style={[styles.line, !l.text.trim() && styles.gap, dim && { color: studio.textMuted }]}>
                  {l.text || ' '}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tr('Изменить текст песни')}
        onPress={onEdit}
        hitSlop={6}
        style={({ pressed }) => [styles.edit, pressed && { opacity: 0.7 }]}
      >
        <Pencil size={18} color={studio.textStrong} />
      </Pressable>
    </View>
  );
});

const styles = themed(() => StyleSheet.create({
  stage: { overflow: 'hidden' },
  list: { paddingHorizontal: GUTTER, paddingTop: 8, paddingBottom: 80, gap: 14 },
  line: { ...font.heavy, fontSize: 26, lineHeight: 31, letterSpacing: -0.3, color: studio.textStrong },
  gap: { fontSize: 10, lineHeight: 10 },
  empty: { flex: 1, justifyContent: 'center', paddingHorizontal: GUTTER + 8, paddingRight: 72, gap: 8 },
  emptyTitle: { ...font.heavy, fontSize: 26, lineHeight: 31, color: studio.textStrong },
  emptySub: { ...font.regular, fontSize: 14, lineHeight: 20, color: studio.textSecondary },
  edit: {
    position: 'absolute',
    right: GUTTER,
    bottom: 10,
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: tint(0.12),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: studio.outline,
  },
}));
