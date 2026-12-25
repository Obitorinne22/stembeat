// Consents before an account is used. Separate boxes, never ticked in advance: the law wants the
// consent to data processing apart from the terms.
import { Check } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';

import { tr, useLang } from '@/lib/i18n';
import { openLegal, type LegalPage } from '@/lib/legal';
import { spacing, studio, type } from '@/theme';

export type Consents = { terms: boolean; data: boolean; profile: boolean };
export const NO_CONSENTS: Consents = { terms: false, data: false, profile: false };
export const allGiven = (c: Consents) => c.terms && c.data && c.profile;

export function ConsentChecks({ value, onChange }: { value: Consents; onChange: (v: Consents) => void }) {
  const russian = useLang((s) => s.lang) === 'ru';
  return (
    <View style={{ gap: spacing[1] }}>
      <Row
        text={tr('Мне исполнилось 13 лет. Я принимаю [Условия использования] и [Политику конфиденциальности]')}
        links={['terms', 'privacy']}
        checked={value.terms}
        onChange={(terms) => onChange({ ...value, terms })}
      />
      <Row
        text={tr('Даю согласие на [обработку персональных данных]')}
        links={['consent']}
        checked={value.data}
        onChange={(data) => onChange({ ...value, data })}
      />
      <Row
        text={tr('Показывать [мой профиль] другим пользователям')}
        // This page exists in Russian only.
        links={russian ? ['consent-public'] : []}
        checked={value.profile}
        onChange={(profile) => onChange({ ...value, profile })}
      />
    </View>
  );
}

/** [Brackets] in the text become links, in order; without a link they are plain words. */
function Row({ text, links, checked, onChange }: { text: string; links: LegalPage[]; checked: boolean; onChange: (v: boolean) => void }) {
  const parts = text.split(/\[([^\]]*)\]/);
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={text.replace(/[[\]]/g, '')}
      onPress={() => onChange(!checked)}
      style={{ flexDirection: 'row', gap: spacing[3], paddingVertical: spacing[2] }}
    >
      <View
        style={{
          width: 22,
          height: 22,
          borderRadius: 7,
          borderWidth: 1.5,
          borderColor: checked ? studio.textPrimary : studio.outline,
          backgroundColor: checked ? studio.textPrimary : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {checked && <Check size={14} color={studio.backgroundBody} strokeWidth={3} />}
      </View>
      <Text style={[type.caption, { flex: 1 }]}>
        {parts.map((part, i) => {
          const page = i % 2 ? links[(i - 1) / 2] : undefined;
          return page ? (
            <Text key={i} accessibilityRole="link" onPress={() => openLegal(page)} style={{ color: studio.textPrimary, textDecorationLine: 'underline' }}>
              {part}
            </Text>
          ) : (
            part
          );
        })}
      </Text>
    </Pressable>
  );
}
