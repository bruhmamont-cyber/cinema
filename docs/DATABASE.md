# База данных КиноЗал (PostgreSQL 16)

Схема создаётся файлом `api/src/schema.sql` автоматически при запуске сервера (`CREATE TABLE IF NOT EXISTS`). Начальные данные — `npm run seed` (7 реальных фильмов из проката (октябрь 2026), 4 зала, 458 мест, ~150 сеансов, 3 пользователя, 2 промокода, правила цен, отзывы).

## ER-диаграмма

```mermaid
erDiagram
  users ||--o{ orders : "оформляет"
  users ||--o{ reviews : "пишет"
  users ||--o{ favorites : "избранное"
  movies ||--o{ favorites : "в избранном"
  users ||--o{ loyalty_transactions : "бонусы"
  users ||--o{ password_resets : "сброс пароля"
  users ||--o{ oauth_accounts : "вход через соцсети"
  movies ||--o{ shows : "идёт в"
  movies ||--o{ reviews : "имеет"
  halls ||--o{ seats : "содержит"
  halls ||--o{ shows : "проходит в"
  shows ||--o{ show_prices : "цены"
  shows ||--o{ orders : "заказы"
  shows ||--o{ tickets : "билеты"
  orders ||--o{ tickets : "включает"
  orders }o--o| promocodes : "промокод"
  seats ||--o{ tickets : "место"
  orders ||--o{ loyalty_transactions : "начисление"
```

Связи «один ко многим»: у зала много мест и сеансов; у фильма много сеансов и отзывов; у заказа много билетов; у пользователя много заказов. Билет связывает три сущности: заказ, сеанс и место.

## Таблицы

### users

Пользователи. Роль в поле role: user / controller / admin. Пароль хранится только как хеш bcrypt.

| Поле | Тип | NULL | Ключ |
|---|---|---|---|
| `id` | uuid | нет | PK |
| `email` | text | да |  |
| `phone` | text | да |  |
| `password_hash` | text | да |  |
| `name` | text | нет |  |
| `role` | text | нет |  |
| `loyalty_points` | int | нет |  |
| `created_at` | timestamptz | нет |  |

### password_resets

Одноразовые токены восстановления пароля. В базе только SHA-256 хеш токена, срок жизни 30 минут.

| Поле | Тип | NULL | Ключ |
|---|---|---|---|
| `id` | int | нет | PK |
| `user_id` | uuid | нет | FK → users |
| `token_hash` | text | нет |  |
| `expires_at` | timestamptz | нет |  |
| `used_at` | timestamptz | да |  |
| `created_at` | timestamptz | нет |  |

### oauth_accounts

Привязка входа через Telegram / Google к пользователю.

| Поле | Тип | NULL | Ключ |
|---|---|---|---|
| `provider` | text | нет | PK |
| `uid` | text | нет | PK |
| `user_id` | uuid | нет | FK → users |

### movies

Фильмы афиши (is_active = false — скрыт с афиши).

| Поле | Тип | NULL | Ключ |
|---|---|---|---|
| `id` | int | нет | PK |
| `slug` | text | нет |  |
| `title` | text | нет |  |
| `original_title` | text | да |  |
| `synopsis` | text | нет |  |
| `duration_min` | int | нет |  |
| `age_rating` | int | нет |  |
| `genres` | text[] | нет |  |
| `director` | text | нет |  |
| `cast_list` | text[] | нет |  |
| `year` | int | да |  |
| `rating_kp` | numeric | да |  |
| `rating_imdb` | numeric | да |  |
| `poster_url` | text | да |  |
| `backdrop_url` | text | да |  |
| `trailer_url` | text | да |  |
| `trailer_url_4k` | text | да |  |
| `accent` | text | нет |  |
| `accent2` | text | нет |  |
| `is_premiere` | bool | нет |  |
| `is_active` | bool | нет |  |

### halls

Кинозалы.

| Поле | Тип | NULL | Ключ |
|---|---|---|---|
| `id` | int | нет | PK |
| `name` | text | нет |  |
| `format` | text | нет |  |
| `capacity` | int | нет |  |

### seats

Места в зале: ряд, номер, категория (standard / vip / sofa) и координаты на схеме.

| Поле | Тип | NULL | Ключ |
|---|---|---|---|
| `id` | int | нет | PK |
| `hall_id` | int | нет | FK → halls |
| `row_label` | text | нет |  |
| `number` | int | нет |  |
| `category` | text | нет |  |
| `x` | numeric | нет |  |
| `y` | numeric | нет |  |

### shows

Сеансы. Ограничение EXCLUDE не даёт двум сеансам пересечься по времени в одном зале.

| Поле | Тип | NULL | Ключ |
|---|---|---|---|
| `id` | int | нет | PK |
| `movie_id` | int | нет | FK → movies |
| `hall_id` | int | нет | FK → halls |
| `starts_at` | timestamptz | нет |  |
| `ends_at` | timestamptz | нет |  |
| `language` | text | нет |  |
| `dubbed` | bool | нет |  |
| `format` | text | нет |  |
| `status` | text | нет |  |

### show_prices

Цена каждой категории мест на конкретный сеанс.

| Поле | Тип | NULL | Ключ |
|---|---|---|---|
| `show_id` | int | нет | PK, FK → shows |
| `category` | text | нет | PK |
| `price` | int | нет |  |

### pricing_rules

Правила динамических цен (день недели, время, формат зала).

| Поле | Тип | NULL | Ключ |
|---|---|---|---|
| `id` | int | нет | PK |
| `name` | text | нет |  |
| `weekdays` | int4[] | да |  |
| `time_from` | time without time zone | да |  |
| `time_to` | time without time zone | да |  |
| `hall_format` | text | да |  |
| `multiplier` | numeric | нет |  |

### promocodes

Промокоды (процент или фиксированная скидка, лимит использований).

| Поле | Тип | NULL | Ключ |
|---|---|---|---|
| `id` | int | нет | PK |
| `code` | text | нет |  |
| `type` | text | нет |  |
| `value` | int | нет |  |
| `valid_from` | timestamptz | да |  |
| `valid_to` | timestamptz | да |  |
| `usage_limit` | int | да |  |
| `used_count` | int | нет |  |
| `is_active` | bool | нет |  |

### orders

Заказы. Статусы: pending (ожидает оплаты), paid, cancelled, failed, refunded.

| Поле | Тип | NULL | Ключ |
|---|---|---|---|
| `id` | uuid | нет | PK |
| `user_id` | uuid | да | FK → users |
| `email` | text | нет |  |
| `show_id` | int | нет | FK → shows |
| `seat_ids` | int4[] | нет |  |
| `session_id` | text | нет |  |
| `status` | text | нет |  |
| `subtotal` | int | нет |  |
| `discount` | int | нет |  |
| `bonus_used` | int | нет |  |
| `total` | int | нет |  |
| `promo_id` | int | да | FK → promocodes |
| `payment_ref` | text | да |  |
| `access_token` | text | нет |  |
| `expires_at` | timestamptz | нет |  |
| `created_at` | timestamptz | нет |  |
| `paid_at` | timestamptz | да |  |

### tickets

Билеты. Уникальный индекс (show_id, seat_id) среди статусов valid/used: одно место нельзя продать дважды.

| Поле | Тип | NULL | Ключ |
|---|---|---|---|
| `id` | uuid | нет | PK |
| `order_id` | uuid | нет | FK → orders |
| `show_id` | int | нет | FK → shows |
| `seat_id` | int | нет | FK → seats |
| `price` | int | нет |  |
| `status` | text | нет |  |
| `short_code` | text | нет |  |
| `used_at` | timestamptz | да |  |
| `created_at` | timestamptz | нет |  |

### payment_events

Журнал платежей. payment_ref — первичный ключ, поэтому повторное уведомление платёжной системы не создаёт дубль.

| Поле | Тип | NULL | Ключ |
|---|---|---|---|
| `payment_ref` | text | нет | PK |
| `order_id` | uuid | нет |  |
| `status` | text | нет |  |
| `created_at` | timestamptz | нет |  |

### loyalty_transactions

История начисления и списания бонусов.

| Поле | Тип | NULL | Ключ |
|---|---|---|---|
| `id` | int | нет | PK |
| `user_id` | uuid | нет | FK → users |
| `order_id` | uuid | да | FK → orders |
| `delta` | int | нет |  |
| `reason` | text | нет |  |
| `created_at` | timestamptz | нет |  |

### favorites

Избранное («Хочу посмотреть»). Составной ключ не даёт добавить фильм дважды.

| Поле | Тип | NULL | Ключ |
|---|---|---|---|
| `user_id` | uuid | нет | PK, FK → users (ON DELETE CASCADE) |
| `movie_id` | int | нет | PK, FK → movies (ON DELETE CASCADE) |
| `created_at` | timestamptz | нет |  |

### reviews

Отзывы на фильмы. Оставить может только тот, кто посетил сеанс: билет погашен контролёром или сеанс уже закончился. Один отзыв на фильм от одного пользователя (уникальный индекс `uq_review_user_movie`).

| Поле | Тип | NULL | Ключ |
|---|---|---|---|
| `id` | int | нет | PK |
| `movie_id` | int | нет | FK → movies |
| `user_id` | uuid | да | FK → users |
| `author` | text | нет |  |
| `rating` | int | нет |  |
| `body` | text | нет |  |
| `created_at` | timestamptz | нет |  |

### outbox

Очередь исходящих писем (в разработке письма пишутся сюда).

| Поле | Тип | NULL | Ключ |
|---|---|---|---|
| `id` | int | нет | PK |
| `kind` | text | нет |  |
| `to_addr` | text | нет |  |
| `subject` | text | нет |  |
| `body` | text | нет |  |
| `attachments` | text[] | нет |  |
| `created_at` | timestamptz | нет |  |

### settings

Служебные настройки key → value.

| Поле | Тип | NULL | Ключ |
|---|---|---|---|
| `key` | text | нет | PK |
| `value` | text | нет |  |

## Ограничения целостности (защита на уровне базы)

- `uq_ticket_show_seat` — уникальный индекс по (show_id, seat_id) для билетов valid/used: **одно место невозможно продать дважды**, даже при ошибке в коде.
- `EXCLUDE USING gist` в `shows` — два сеанса не могут пересекаться по времени в одном зале.
- `CHECK (role IN ('user','admin','controller'))` в `users` — допустимы только три роли.
- `CHECK (email IS NOT NULL OR phone IS NOT NULL)` — у пользователя есть хотя бы один способ входа.
- `loyalty_points >= 0` — бонусы не уходят в минус.
- `ON DELETE CASCADE` для зависимых записей (места зала, токены сброса пароля, привязки соцсетей).

## Redis (временные данные)

| Ключ | Что хранит | Срок |
|---|---|---|
| `hold:{showId}:{seatId}` | Бронь места за сессией покупателя | 10 минут (максимум 15 суммарно) |
| `hold:{showId}:{seatId}` со значением `SOLD` | Проданное место (быстрая проверка) | без срока, восстанавливается из PostgreSQL при старте |
| `otp:{phone}` | Хеш SMS-кода | 5 минут |
| `forgot-cooldown:{email}` | Защита от спама письмами сброса | 1 минута |
| `rl:*` | Счётчики ограничения частоты запросов | окно 10–15 минут |
