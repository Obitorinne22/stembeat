// Profile → «Тема»: like the phone by default, or light / dark by hand (lib/theme.ts).
import { View } from 'react-native';

import { tr } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';
import { spacing, type Scheme } from '@/theme';
import { SectionLabel, Segmented } from './ui';

export function ThemePicker({ style, onPick }: { style?: object; onPick?: () => void }) {
  const picked = useTheme((s) => s.picked);
  return (
    <View style={[{ gap: spacing[3] }, style]}>
      <SectionLabel>{tr('Тема')}</SectionLabel>
      <Segmented<Scheme | 'phone'>
        accessibilityLabel={tr('Тема')}
        options={[
          { id: 'phone', label: tr('Как в системе') },
          { id: 'light', label: tr('Светлая') },
          { id: 'dark', label: tr('Тёмная') },
        ]}
        value={picked ?? 'phone'}
        onChange={(id) => {
          onPick?.();
          useTheme.getState().pick(id === 'phone' ? null : id);
        }}
      />
    </View>
  );
}
