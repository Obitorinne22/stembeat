# Оплата Pro: что нужно сделать один раз

В коде всё готово (RevenueCat, `mobile/src/lib/purchases.ts`). Настоящая оплата включится в сборке для App Store/TestFlight, когда будет:

1. **Apple Developer Program** ($99 в год). С бесплатным Apple ID (Sideloadly) оплату проверить нельзя: там есть только кнопка «Включить Pro для теста».
2. **App Store Connect → Подписки**: группа «Hella Sound Pro» и две подписки:
   - `hella_pro_month`: $4.99 в месяц;
   - `hella_pro_year`: $29.99 в год, бесплатный пробный период 1 неделя.
3. **RevenueCat** (бесплатно до $2.5k выручки в месяц): новый проект → приложение iOS (bundle id из app.json) → подключить App Store Connect API key.
   - Entitlement `pro`, к нему обе подписки.
   - Offering `default`, пакеты Monthly и Annual.
4. Публичный ключ RevenueCat для iOS (начинается с `appl_`) положить в секрет сборки как `EXPO_PUBLIC_REVENUECAT_IOS_KEY`.

Что в Free и что в Pro (решено 2026-11-28, «Pro = без лимитов»):

| | Free | Pro |
|---|---|---|
| Новые треки | 3 в неделю | без лимита |
| Сохранение | MP3 | MP3 и WAV |
| Запись DJ-сета | до 10 минут | любая длина |
| Видео для TikTok/Reels | с надписью HELLA SOUND | без надписи |
| Качество разделения | Быстро, Чисто | + Максимум |

Командные аккаунты (`profiles.is_staff`) получают Pro бесплатно, App Store его не отключает.
