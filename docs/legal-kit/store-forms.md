# Анкеты магазинов о данных: готовые ответы

Ответы сверены с кодом main (b93b8c4, 25.12.2026). Если приложение начнёт собирать что-то новое, обновить здесь и в политике в одном PR.

Ссылки для всех анкет (заработают после публикации страниц):
- Политика: https://obitorinne22.github.io/stembeat/en/privacy.html (RU: /ru/privacy.html)
- Удаление аккаунта: https://obitorinne22.github.io/stembeat/en/delete-account.html
- Условия: /en/terms.html · Правила контента: /en/copyright.html

## RuStore (консоль разработчика)

- Ссылка на политику конфиденциальности: русская версия `/ru/privacy.html`.
- Пользовательское соглашение: `/ru/terms.html`.
- Сведения о разработчике (ФИО, адрес, ИНН) должны быть в приложении или рядом с ним (п. 4.4 соглашения RuStore): они есть в разделе «Кто мы» политики, как только заполнены.
- Возрастной рейтинг: в приложении есть пользовательский контент (Сцена) с жалобами и блокировкой; отвечать на анкету рейтинга честно, ориентир 12+ или 16+.

## Google Play: Data safety

Собираются ли данные: **Да**. Передаются ли третьим лицам: **Нет** (Supabase и Modal работают по нашему поручению, по правилам Google это не «передача»). Шифрование при передаче: **Да**. Можно ли запросить удаление: **Да**, ссылка на страницу удаления. Независимая проверка безопасности: **Нет**.

| Тип данных в анкете | Собирается | Обязательно? | Зачем (варианты Google) |
|---|---|---|---|
| Personal info → Email address | Да | Обязательно | App functionality, Account management |
| Personal info → Name | Да | Обязательно (имя в профиле) | App functionality, Account management |
| Personal info → User IDs | Да | Обязательно | Account management, App functionality |
| Photos and videos → Photos | Да | По желанию (аватар, обложки) | App functionality |
| Photos and videos → Videos | Да | По желанию (звук из видео; хранится только звук) | App functionality |
| Audio → Voice or sound recordings | Да | По желанию (запись в Студии) | App functionality |
| Audio → Music files | Да | По желанию (треки на разделение) | App functionality |
| Audio → Other audio files | Да | По желанию (дорожки, экспорты) | App functionality |
| App activity → App interactions | Да | Обязательно (лайки, подписки, прослушивания) | App functionality |
| App activity → Other user-generated content | Да | По желанию (публикации, тексты песен при распознавании) | App functionality |
| App activity → Other actions | Да | Обязательно (счётчики разделений, «Хочу Pro») | App functionality, Fraud prevention, security, and compliance |

Не собираются: местоположение, контакты, финансы, здоровье, сообщения, файлы и документы, календарь, данные о работе приложения (журнал сбоев остаётся на телефоне), идентификаторы устройства и рекламный ID, история браузера.

Данные «обрабатываются временно» (ephemeral): **Нет** (файлы хранятся 24 ч – 30 дней).

## Apple App Store: App Privacy

- Data Used to Track You: **нет**. Трекинга нет, окно ATT не нужно.
- Data Linked to You (всё с целью **App Functionality**):
  - Contact Info → Email Address, Name
  - User Content → Photos or Videos, Audio Data, Other User Content
  - Identifiers → User ID
  - Usage Data → Product Interaction
- Data Not Linked to You: нет.
- Diagnostics: не собираются.
- Privacy Policy URL и (по желанию) User Privacy Choices URL = страница удаления аккаунта.
- Удаление аккаунта внутри приложения есть (5.1.1(v)). Жалобы, блокировка, фильтр и контакты есть (1.2).
- Sign in with Apple должен стоять рядом с Google в сборке для App Store (4.8), это уже предусмотрено кодом.

## Google: экран согласия OAuth (вход через Google)

- Application home page: https://obitorinne22.github.io/stembeat/
- Privacy policy: https://obitorinne22.github.io/stembeat/en/privacy.html
- Terms of service: https://obitorinne22.github.io/stembeat/en/terms.html
- Authorized domain: `obitorinne22.github.io` (подтвердить в Google Search Console).
- Области доступа: только `openid`, `email`, `profile` (не требуют проверки чувствительных областей).
