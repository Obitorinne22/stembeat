// Subscription purchases. RevenueCat needs the App Store products and its API key
// (EXPO_PUBLIC_REVENUECAT_IOS_KEY) and a development build; until then the plans are shown with
// the planned prices and buying explains that, with a test switch in development.
import { Alert } from 'react-native';

import { setPlan } from './pro';

export type PlanId = 'week' | 'month' | 'year';

export type Plan = { id: PlanId; title: string; price: string; per: string; note?: string; badge?: string };

/** Planned prices (product concept); the App Store will show local ones once RevenueCat is on. */
export const PLANS: Plan[] = [
  { id: 'year', title: 'Год', price: '$39.99', per: 'в год', note: '$3.33 в месяц · 3 дня бесплатно', badge: '−52%' },
  { id: 'month', title: 'Месяц', price: '$6.99', per: 'в месяц' },
  { id: 'week', title: 'Неделя', price: '$2.99', per: 'в неделю' },
];

const KEY = process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY;

export const purchasesReady = () => !!KEY;

export async function buy(plan: PlanId): Promise<boolean> {
  if (!KEY) {
    return new Promise((resolve) => {
      const buttons: { text: string; style?: 'cancel'; onPress: () => void }[] = [
        { text: 'Понятно', style: 'cancel', onPress: () => resolve(false) },
      ];
      if (__DEV__) {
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
