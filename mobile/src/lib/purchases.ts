// Subscription purchases through RevenueCat (react-native-purchases). It needs the App Store products
// (an Apple Developer account), the RevenueCat project with entitlement «pro» and a default offering
// with the monthly and annual packages, and its public key in EXPO_PUBLIC_REVENUECAT_IOS_KEY at build
// time. Without the key (Expo Go, sideloaded test builds) the plans show the planned prices and buying
// explains that, with a test switch.
import Constants from 'expo-constants';
import { Alert } from 'react-native';

import { setPlan } from './pro';
import { useStore } from './store';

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
            setPlan('pro', true);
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
  try {
    const rc = await ready();
    if (!rc) throw new Error('Покупки недоступны в этой сборке');
    const offerings = await rc.Purchases.getOfferings();
    const pkgs = offerings.current?.availablePackages ?? [];
    const want = plan === 'year' ? rc.PACKAGE_TYPE.ANNUAL : rc.PACKAGE_TYPE.MONTHLY;
    const pkg = pkgs.find((p) => p.packageType === want);
    if (!pkg) throw new Error('Подписка пока не настроена в App Store');
    const { customerInfo } = await rc.Purchases.purchasePackage(pkg);
    apply(customerInfo);
    return isProInfo(customerInfo);
  } catch (e) {
    const err = e as { userCancelled?: boolean; message?: string };
    if (!err.userCancelled) Alert.alert('Покупка не прошла', err.message ?? String(e));
    return false;
  }
}

export async function restore(): Promise<void> {
  if (!KEY) {
    Alert.alert('Восстановить покупки', 'Восстановление заработает в сборке для App Store.');
    return;
  }
  try {
    const rc = await ready();
    if (!rc) throw new Error('Покупки недоступны в этой сборке');
    const info = await rc.Purchases.restorePurchases();
    apply(info);
    Alert.alert('Восстановить покупки', isProInfo(info) ? 'Pro снова включён.' : 'Активной подписки на этом Apple ID нет.');
  } catch (e) {
    Alert.alert('Не удалось восстановить', (e as Error).message);
  }
}

// ---------------------------------------------------------------------------------------------
// RevenueCat: loaded only when the key is set, so Expo Go and test builds never touch the module.

type RC = typeof import('react-native-purchases');
type Info = import('react-native-purchases').CustomerInfo;
const ENTITLEMENT = 'pro';
let rcPromise: Promise<{ Purchases: RC['default']; PACKAGE_TYPE: RC['PACKAGE_TYPE'] } | null> | null = null;

const isProInfo = (info: Info) => !!info.entitlements.active[ENTITLEMENT];

/** The store's word wins over the local flag, except for staff (free Pro) and the test switch. */
function apply(info: Info) {
  if (isProInfo(info)) setPlan('pro');
  else if (!useStore.getState().planManual) setPlan('free');
}

function ready() {
  if (!KEY) return Promise.resolve(null);
  if (!rcPromise) {
    rcPromise = import('react-native-purchases')
      .then((m) => {
        m.default.configure({ apiKey: KEY });
        m.default.addCustomerInfoUpdateListener(apply);
        return { Purchases: m.default, PACKAGE_TYPE: m.PACKAGE_TYPE };
      })
      .catch(() => null);
  }
  return rcPromise;
}

/** At launch and after sign-in: tie purchases to the account and refresh Pro from the store. */
export async function syncPurchases(userId: string | null) {
  const rc = await ready();
  if (!rc) return;
  try {
    if (userId) await rc.Purchases.logIn(userId);
    apply(await rc.Purchases.getCustomerInfo());
  } catch {
    // Offline: keep the last known plan.
  }
}
