# Bess Music (бывшие Hella Sound и StemBeat)

Мобильное приложение (iOS и Android): загружаешь свой трек, получаешь 4 дорожки (вокал, ударные, бас, остальное), микшируешь и сохраняешь бит, минус или акапеллу.

```
mobile/   Expo (React Native, TypeScript, Expo Router, SDK 58)
backend/  FastAPI + Demucs (htdemucs / htdemucs_ft) + ведущий вокал (UVR MDX-Net Karaoke 2, ONNX) + librosa
```

## Запуск приложения

```bash
cd mobile
npm install
npx expo start          # открыть в Expo Go на телефоне (QR-код)
```

Сервер приложение ищет само: в разработке это порт 8000 на том же компьютере, где запущен `npx expo start`. Адрес можно задать явно через `EXPO_PUBLIC_API_URL`. Если сервер не отвечает, новый трек обрабатывается как демо: прогресс имитируется, играет исходный файл.

Проверки: `npm run typecheck`, `npm run lint`.

## Запуск бэкенда

### В облаке (Modal), основной вариант

Сервер живёт на [Modal](https://modal.com) (`backend/modal_app.py`): API на дешёвом CPU-контейнере, видеокарта T4 включается только на время разделения и засыпает через минуту. Стемы, дубли и `job.json` лежат на томе `stembeat-data`, переживают перезапуски. Оба контейнера засыпают без запросов, так что в простое ничего не тратится. Без карты в аккаунте Modal ничего не списывает: когда бесплатный лимит месяца кончится, задачи просто остановятся.

1. Зарегистрироваться на modal.com через GitHub, создать ключ: Settings → API Tokens → New Token.
2. В GitHub: Settings → Secrets and variables → Actions → два секрета `MODAL_TOKEN_ID` и `MODAL_TOKEN_SECRET`.
3. Actions → «Deploy backend» → Run workflow (дальше выкладывается сам при каждом изменении `backend/` в main). Адрес сервера виден в итогах запуска: `https://<workspace>--stembeat-api.us-east.modal.run`.
4. Этот адрес вписать в `mobile/.env` как `EXPO_PUBLIC_API_URL`.

В приложении сервер выбирается так: облако (`EXPO_PUBLIC_API_URL`), если оно задано. В разработке на экране «Проверка» можно переключиться на «Мой ПК» (start-server.bat на компьютере с `npx expo start`), выбор запоминается. Треки, разделённые на одном сервере, другой не знает: для них есть «Разделить заново».

### На своём компьютере

**Windows, одним файлом:** дважды щёлкни `start-server.bat` в корне репозитория. Он сам поставит Python 3.13 и ffmpeg (через winget), окружение и запустит сервер на CPU. Первый запуск занимает 5–10 минут, первая обработка ещё скачает модель Demucs (~80 МБ). На процессоре трек на 3–4 минуты делится несколько минут, зависит от компьютера.

Вручную (macOS/Linux):

```bash
cd backend
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt          # нужен ffmpeg в системе
STEMBEAT_DEVICE=cpu uvicorn app.main:app --reload --host 0.0.0.0
```

На GPU: `docker build -t stembeat-api backend && docker run --gpus all -p 8000:8000 stembeat-api`.

Тесты (без GPU, Demucs подменяется): `pip install -r requirements-dev.txt && pytest`.

### API
| Метод | Путь | Что делает |
|---|---|---|
| POST | `/jobs` | загрузка файла (multipart `file`): аудио до 60 МБ или видео (MP4, MOV, WEBM…) до 200 МБ, из него берётся звук; до 10 минут |
| GET | `/jobs/{id}` | статус, прогресс, этап, готовые дорожки, BPM, тональность |
| DELETE | `/jobs/{id}` | отменить и удалить |
| GET | `/jobs/{id}/stems/{vocals,drums,bass,other}.mp3` | дорожка |
| POST | `/jobs/{id}/mix` | экспорт: `{"volumes": {...}, "format": "mp3"\|"wav"}` → один файл с миксом |

## Вход и регистрация (Supabase)

Способы входа: Apple, Google, почта + пароль. Профиль: имя (обязательно), фамилия (необязательно), никнейм (обязательно, уникальный), о себе, фото.

1. Создай проект на supabase.com и выполни `supabase/migrations/20261109000000_profiles.sql` (SQL Editor или `supabase db push`). Он создаёт таблицу `profiles` с RLS, триггер профиля при регистрации по почте и публичный бакет `avatars`.
2. В `mobile/.env` впиши `EXPO_PUBLIC_SUPABASE_URL` и `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
3. Authentication → URL Configuration: добавь redirect `stembeat://auth/callback`.
4. Authentication → Providers:
   - **Google**: OAuth Client ID и Secret из Google Cloud Console (тип Web application, redirect `https://<project>.supabase.co/auth/v1/callback`).
   - **Apple**: в Apple Developer включи Sign in with Apple для `app.stembeat`, создай Services ID и ключ, впиши их в Supabase. На iPhone вход нативный, на Android через браузер.
   - **Email**: включён по умолчанию; подтверждение почты по желанию.

Без ключей Supabase вход работает локально (демо), чтобы смотреть экраны в Expo Go. Вход через Apple в Expo Go не работает, нужна dev-сборка (`npx expo run:ios` или EAS).

## Структура приложения

- `src/app/(tabs)/index.tsx` Главная, `library.tsx` Медиатека. Таб-бар: Главная · «+» по центру · Медиатека.
- `src/app/track/[id].tsx` экран трека: пластинка, пресеты (Оригинал · Бит · Минус · Акапелла, равные по ширине), волна, дорожки с M/S, инструменты.
- `src/app/processing/[id].tsx` прогресс разделения.
- `src/app/(auth)/welcome.tsx`, `email.tsx` вход и регистрация; `onboarding.tsx` имя и ник после Apple/Google.
- `src/app/profile.tsx` профиль: фото, имя, фамилия, ник, о себе, выход. Открывается кружком-аватаром сверху справа.
- `src/components/Vinyl.tsx` пластинка с 4-цветной наклейкой, свечением под бит и вращением.
- `src/theme` токены дизайна v3 (`tokens.ts`), `src/lib` стор, API, плеер, пресеты.

## Дальше

1. Экспорт микса в MP3/WAV (сведение на сервере), вкладка «Готовые».
2. Supabase: хранение треков в облаке (авторизация и профиль уже есть).
3. Нативный движок звука (react-native-audio-api): точная синхронизация, темп, тон, луп, уровни для свечения пластинки.
4. RevenueCat: Free/Pro.
5. «Сцена»: публикация своих треков из профиля.
6. Логотип и название (слот в шапке и сплэш).


## Engineering and beta readiness

- [Security audit and remediation status](docs/security-audit-2026-12-15.md)
- [Supabase RLS and storage review](docs/supabase-rls-audit-2026-12-15.md)
- [Server-side billing and quotas](docs/billing-and-quotas.md)
- [Product and UX audit](docs/product-ux-audit-2026-12-15.md)
- [Closed-beta release checklist](docs/beta-release-checklist.md)
- [Supabase/Modal/RevenueCat configuration](docs/supabase-backend-auth.md)
