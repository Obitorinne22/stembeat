# Письма Bess Music

Вставляются вручную: Supabase → Authentication → Emails → Templates (сначала нужен свой SMTP).

| Файл | Шаблон в Supabase | Subject |
|---|---|---|
| `magic-link.html` | Magic link or OTP | Код входа в Bess Music |
| `confirm-signup.html` | Confirm sign up | Подтверди почту в Bess Music |
| `reset-password.html` | Reset password | Новый пароль в Bess Music |

`logo.png` письма берут по ссылке из ветки `main`: не переименовывать и не удалять.
Код стоит одним блоком, а не по цифре в клетке: так он копируется целиком и телефон узнаёт его сам.
