-- Запросы для показа базы данных на защите.
-- Запуск целиком:  docker compose exec -T postgres psql -U cinema < docs/defense.sql
-- Или построчно в консоли: docker compose exec postgres psql -U cinema  (или вставляйте в Adminer)
\pset border 2
\set ON_ERROR_STOP off

\echo '=== 1. Таблицы базы ==='
\dt

\echo '=== 2. Залы и число мест в каждом ==='
SELECT h.name AS "Зал", h.format AS "Формат", count(s.id) AS "Мест"
FROM halls h JOIN seats s ON s.hall_id = h.id
GROUP BY h.id ORDER BY h.id;

\echo '=== 3. Фильмы и число сеансов ==='
SELECT m.title AS "Фильм", count(s.id) AS "Сеансов"
FROM movies m LEFT JOIN shows s ON s.movie_id = m.id
GROUP BY m.id ORDER BY "Сеансов" DESC;

\echo '=== 4. Ближайшие сеансы (JOIN: сеанс + фильм + зал) ==='
SELECT s.id, m.title AS "Фильм", h.name AS "Зал", to_char(s.starts_at AT TIME ZONE 'Asia/Almaty', 'DD.MM HH24:MI') AS "Начало"
FROM shows s JOIN movies m ON m.id = s.movie_id JOIN halls h ON h.id = s.hall_id
WHERE s.starts_at > now() ORDER BY s.starts_at LIMIT 8;

\echo '=== 5. Выручка и билеты по фильмам (только оплаченные заказы) ==='
SELECT m.title AS "Фильм", count(t.id) AS "Билетов", coalesce(sum(t.price), 0) AS "Выручка, ₸"
FROM movies m
LEFT JOIN shows s ON s.movie_id = m.id
LEFT JOIN tickets t ON t.show_id = s.id AND t.status IN ('valid','used')
GROUP BY m.id ORDER BY "Выручка, ₸" DESC;

\echo '=== 6. Пользователи по ролям ==='
SELECT role AS "Роль", count(*) AS "Пользователей" FROM users GROUP BY role ORDER BY 2 DESC;

\echo '=== 7. Какие ограничения защищают данные ==='
SELECT conname AS "Ограничение", pg_get_constraintdef(oid) AS "Правило"
FROM pg_constraint WHERE conrelid = 'shows'::regclass AND contype IN ('x','c');
SELECT indexname AS "Индекс", indexdef FROM pg_indexes WHERE indexname = 'uq_ticket_show_seat';

\echo '=== 8. ДЕМО: попытка продать одно место дважды (всё откатывается в конце) ==='
BEGIN;
INSERT INTO orders (id, email, show_id, seat_ids, session_id, status, subtotal, total, access_token, expires_at)
VALUES ('00000000-0000-0000-0000-000000000001', 'demo@test.kz', 1, '{1}', 'demo', 'paid', 2000, 2000, 'demo', now() + interval '1 hour');
INSERT INTO tickets (order_id, show_id, seat_id, price, short_code)
VALUES ('00000000-0000-0000-0000-000000000001', 1, 1, 2000, 'DEMO0001');
\echo '--- первый билет на место 1, сеанс 1 продан. Пробуем продать то же место ещё раз:'
INSERT INTO tickets (order_id, show_id, seat_id, price, short_code)
VALUES ('00000000-0000-0000-0000-000000000001', 1, 1, 2000, 'DEMO0002');
ROLLBACK;

\echo '=== 9. ДЕМО: два сеанса в одном зале в одно время (тоже откат) ==='
BEGIN;
INSERT INTO shows (movie_id, hall_id, starts_at, ends_at)
SELECT movie_id, hall_id, starts_at + interval '10 minutes', ends_at FROM shows WHERE status = 'scheduled' ORDER BY id LIMIT 1;
ROLLBACK;
