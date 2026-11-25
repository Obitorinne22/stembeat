// Subscription purchases. RevenueCat needs the App Store products and its API key
// (EXPO_PUBLIC_REVENUECAT_IOS_KEY) and a development build; until then the plans are shown with
// the planned prices and buying explains that, with a test switch in development.
import Constants from 'expo-constants';
import { Alert } from 'react-native';

import { setPlan } from './pro';

export type PlanId = 'month' | 'year';

export type Plan = { id: PlanId; title: string; price: string; per: string; note?: string; badge?: string };

export const TRIAL_DAYS = 7;

/**
 * Planned prices (2026-11-25 proposal): no weekly plan (it reads as a trap), a cheap month and a
 * year at half price with a week's trial. The App Store shows local prices once RevenueCat is on.
 */
export const PLANS: Plan[] = [
  { id: 'year', title: 'Год', price: '$29.99', per: 'в год', note: `$2.50 в месяц · ${TRIAL_DAYS} дней бесплатно`, badge: '−50%' },
  { id: 'month', title: 'Месяц', price: '$4.99', per: 'в месяц' },
];

const KEY = process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY;

export const purchasesReady = () => !!KEY;

export async function buy(plan: PlanId): Promise<boolean> {
  if (!KEY) {
    return new Promise((resolve) => {
      const buttons: { text: string; style?: 'cancel'; onPress: () => void }[] = [
        { text: 'Понятно', style: 'cancel', onPress: () => resolve(false) },
      ];
      // Test builds (development, or installed with Sideloadly) can switch Pro on to try everything.
      if (__DEV__ || Constants.expoConfig?.extra?.sideload) {
        buttons.push({
          text: 'Включить Pro для теста',
          onPress: () => {
            setPlan('pro');
            resolve(true);
          },
        });
      }
      Alert.alert(
        'Оплата появится в App Store',
        `Подписка «${PLANS.find((p) => p.id === plan)?.title}» заработает в сборке для App Store. Пока можно включить Pro для проверки.`,
        buttons,
      );
    });
  }
  // RevenueCat goes here: Purchases.purchasePackage(...) and entitlement «pro» -> setPlan('pro').
  Alert.alert('Скоро', 'Покупки подключаются.');
  return false;
}

export async function restore(): Promise<void> {
  Alert.alert('Восстановить покупки', KEY ? 'Проверяю…' : 'Восстановление заработает в сборке для App Store.');
}
