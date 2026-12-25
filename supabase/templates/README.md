# Письма Hella Sound

Вставляются вручную: Supabase → Authentication → Emails → Templates (сначала нужен свой SMTP).

| Файл | Шаблон в Supabase | Subject |
|---|---|---|
| `magic-link.html` | Magic link or OTP | Код входа в Hella Sound |
| `confirm-signup.html` | Confirm sign up | Подтверди почту в Hella Sound |
| `reset-password.html` | Reset password | Новый пароль в Hella Sound |

`logo.png` письма берут по ссылке из ветки `main`: не переименовывать и не удалять.
Код стоит одним блоком, а не по цифре в клетке: так он копируется целиком и телефон узнаёт его сам.
