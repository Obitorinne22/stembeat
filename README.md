# StemBeat

Мобильное приложение (iOS и Android): загружаешь свой трек, получаешь 4 дорожки (вокал, ударные, бас, остальное), микшируешь и сохраняешь бит, минус или акапеллу.

```
mobile/   Expo (React Native, TypeScript, Expo Router, SDK 58)
backend/  FastAPI + Demucs (htdemucs) + librosa, Docker-образ под GPU
```

## Запуск приложения

```bash
cd mobile
npm install
npx expo start          # открыть в Expo Go на телефоне (QR-код)
```

Без `EXPO_PUBLIC_API_URL` приложение работает в демо-режиме: обработка имитируется, звука нет. Чтобы подключить бэкенд, скопируй `.env.example` в `.env` и укажи адрес сервера.

Проверки: `npm run typecheck`, `npm run lint`.

## Запуск бэкенда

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
| POST | `/jobs` | загрузка файла (multipart `file`), до 60 МБ и 10 минут |
| GET | `/jobs/{id}` | статус, прогресс, этап, готовые дорожки, BPM, тональность |
| DELETE | `/jobs/{id}` | отменить и удалить |
| GET | `/jobs/{id}/stems/{vocals,drums,bass,other}.mp3` | дорожка |

## Структура приложения

- `src/app/(tabs)/index.tsx` Главная, `library.tsx` Медиатека. Таб-бар: Главная · «+» по центру · Медиатека.
- `src/app/track/[id].tsx` экран трека: пластинка, пресеты (Оригинал · Бит · Минус · Акапелла, равные по ширине), волна, дорожки с M/S, инструменты.
- `src/app/processing/[id].tsx` прогресс разделения.
- `src/app/profile.tsx` профиль: фото, имя, ник, о себе. Открывается кружком-аватаром сверху справа.
- `src/components/Vinyl.tsx` пластинка с 4-цветной наклейкой, свечением под бит и вращением.
- `src/theme` токены дизайна v3 (`tokens.ts`), `src/lib` стор, API, плеер, пресеты.

## Дальше

1. Экспорт микса в MP3/WAV (сведение на сервере), вкладка «Готовые».
2. Supabase: авторизация, хранение треков и профиля, аватар в Storage.
3. Нативный движок звука (react-native-audio-api): точная синхронизация, темп, тон, луп, уровни для свечения пластинки.
4. RevenueCat: Free/Pro.
5. «Сцена»: публикация своих треков из профиля.
6. Логотип и название (слот в шапке и сплэш).
