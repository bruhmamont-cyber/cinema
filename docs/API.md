# REST API КиноЗал

Базовый адрес: `http://localhost:4000/api`. Формат — JSON. Вход — заголовок `Authorization: Bearer <токен>` (токен выдают `/auth/login`, `/auth/register`, `/auth/reset`).

Статусы ответов: `200` ок · `201` создано · `400` ошибка в данных · `401` нужен вход · `403` не хватает прав · `404` не найдено · `409` конфликт (например, место занято) · `429` слишком много запросов.

## Базовые CRUD-операции (ЛР 3) на примере сущности «Фильм»

| Операция | Метод и адрес | Доступ |
|---|---|---|
| Список всех записей | `GET /movies` | все |
| Одна запись по ID | `GET /movies/{id}` (также работает slug: `/movies/kod-orion`) | все |
| Создание | `POST /admin/movies` | admin |
| Изменение | `PUT /admin/movies/{id}` | admin |
| Удаление | `DELETE /admin/movies/{id}` | admin |

Если у фильма уже есть сеансы или билеты, `DELETE` не ломает историю заказов: фильм скрывается с афиши (`is_active = false`), в ответе `"softDeleted": true`. Иначе запись удаляется физически.

### Примеры (curl)

```bash
# 1. Список
curl http://localhost:4000/api/movies

# 2. Одна запись по id
curl http://localhost:4000/api/movies/1

# 3. Войти администратором и сохранить токен
TOKEN=$(curl -s -X POST http://localhost:4000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@cinema.local","password":"admin12345"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['token'])")

# 4. Создать фильм
curl -X POST http://localhost:4000/api/admin/movies \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"slug":"moi-film","title":"Мой фильм","duration_min":100,"genres":["Драма"],"age_rating":12}'

# 5. Удалить (подставьте id из ответа на создание)
curl -X DELETE http://localhost:4000/api/admin/movies/9 -H "Authorization: Bearer $TOKEN"
```

В PowerShell (Windows) токен получается так:
```powershell
$r = Invoke-RestMethod -Method Post -Uri http://localhost:4000/api/auth/login -ContentType "application/json" -Body '{"email":"admin@cinema.local","password":"admin12345"}'
$h = @{ Authorization = "Bearer $($r.token)" }
Invoke-RestMethod -Method Post -Uri http://localhost:4000/api/admin/movies -Headers $h -ContentType "application/json" -Body '{"slug":"moi-film","title":"Мой фильм","duration_min":100}'
```

Готовые запросы для VS Code (расширение REST Client) или Postman лежат в файле `docs/api.http`.

## Все маршруты

### Каталог (без входа)
| Метод | Адрес | Что делает |
|---|---|---|
| GET | `/meta` | Жанры, форматы, языки для фильтров |
| GET | `/movies` | Список фильмов. Фильтры: `date`, `genre`, `format`, `lang`, `dubbed`, `age`, `q` |
| GET | `/movies/{id или slug}` | Фильм + сеансы на 14 дней + отзывы; для вошедшего ещё `canReview`, `hasReviewed`, `favorite` |
| GET | `/hero` | Фильмы для карусели на главной |
| GET | `/shows` | Сеансы (фильтры по фильму и дате) |
| GET | `/shows/{id}` | Один сеанс: зал, цены |
| GET | `/shows/{id}/seats` | Схема зала со статусами мест |
| POST | `/movies/{id}/reviews` | Отзыв (нужен вход и посещённый сеанс: билет погашен или сеанс закончился; 403 если не был, 409 если уже писал) |
| PUT / DELETE | `/movies/{id}/favorite` | Добавить / убрать из избранного (нужен вход) |
| GET | `/me/favorites` | Список избранных фильмов (нужен вход) |
| GET | `/me/favorite-ids` | Только id избранных (для сердечек на карточках) |

### Аккаунт
| Метод | Адрес | Что делает |
|---|---|---|
| POST | `/auth/register` | Регистрация (email, пароль от 8 символов) |
| POST | `/auth/login` | Вход по email и паролю |
| POST | `/auth/otp/request`, `/auth/otp/verify` | Вход по SMS-коду |
| POST | `/auth/telegram`, `/auth/google` | Вход через соцсети |
| POST | `/auth/forgot` | **Восстановление пароля, шаг 1:** письмо со ссылкой (ответ всегда одинаков) |
| GET | `/auth/reset/check?token=` | Проверка, что ссылка ещё действует |
| POST | `/auth/reset` | **Шаг 2:** `{token, password}`, задаёт новый пароль и сразу входит |
| GET, PATCH | `/me` | Профиль |
| POST | `/me/password` | Смена пароля (`current`, `password`); отзывает токены других устройств, возвращает новый `token` | 
### Покупка билетов
| Метод | Адрес | Что делает |
|---|---|---|
| PUT, GET | `/shows/{id}/holds` | Бронь мест на 10 минут / текущая бронь |
| POST | `/promocodes/validate` | Проверка промокода |
| POST | `/orders` | Создать заказ |
| GET | `/orders/{id}`, `/orders/{id}/pdf` | Заказ и PDF с билетами |
| GET | `/tickets/{id}/qr` | Свежий динамический QR |
| POST | `/orders/{id}/refund` | Возврат |
| POST | `/payments/webhook` | Уведомление платёжной системы (подпись HMAC) |
| POST | `/payments/mock/{orderId}` | Тестовая оплата (только при `MOCK_PAYMENTS=1`) |
| GET | `/me/orders`, `/me/loyalty` | История заказов и бонусы |

### Администратор (роль admin)
`/admin/movies`, `/admin/halls`, `/admin/halls/{id}/layout`, `/admin/shows`, `/admin/shows/{id}/prices`, `/admin/shows/reprice`, `/admin/pricing`, `/admin/promocodes`, `/admin/users`, `/admin/users/{id}/role`, `/admin/outbox`, `/admin/analytics`. Для большинства есть GET (список), POST (создание), PUT/PATCH (изменение) и DELETE (удаление).

### Контролёр (роль controller или admin)
`POST /scanner/verify`, проверка и погашение билета.

## Безопасность API

- **CORS:** сервер принимает запросы браузера только с адреса из `WEB_ORIGIN` (по умолчанию `http://localhost:3000`).
- **Секреты и подключения** вынесены в `.env` (шаблон `api/.env.example`), в коде их нет. В production без секретов сервер не запустится.
- Все входные данные проверяются схемами zod; ошибки возвращаются как `400` с понятным текстом.
- Частота запросов ограничена (вход, регистрация, SMS, сброс пароля).
- Роли проверяются на сервере для каждого защищённого маршрута.

### GET /admin/users — поиск, фильтр, сортировка, страницы
Параметры (все необязательные): `q` — поиск по email, телефону и имени (без учёта регистра); `role` — `user` | `controller` | `admin`; `sort` — `createdAt` | `name` | `email` | `role` | `loyaltyPoints` | `orders` | `spent`; `dir` — `asc` | `desc`; `page`, `limit` (до 100).
Ответ: `{ items: [{ id, email, phone, name, role, loyaltyPoints, createdAt, orders, spent }], total, page, pages }`. Поле сортировки берётся из белого списка, поиск передаётся параметром запроса, поэтому SQL-инъекция невозможна.
