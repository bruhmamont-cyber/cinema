import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config';
import { pool, tx } from '../db';
import { clearCache } from '../redis';
import { HttpError, authOptional, requireRole, wrap } from '../http';
import { BASE_PRICES, computePrices } from '../pricing';
import { verifyToken } from '../tokens';

export const admin = Router();
export const scanner = Router();

const adminOnly = [authOptional, requireRole('admin')];

// ───────── Фильмы ─────────
const movieBody = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/).min(2).max(80),
  title: z.string().min(1).max(200),
  original_title: z.string().max(200).nullish(),
  synopsis: z.string().max(4000).default(''),
  duration_min: z.number().int().min(1).max(600),
  age_rating: z.number().int().min(0).max(21).default(0),
  genres: z.array(z.string().max(40)).max(8).default([]),
  director: z.string().max(200).default(''),
  cast_list: z.array(z.string().max(100)).max(20).default([]),
  year: z.number().int().min(1900).max(2100).nullish(),
  rating_kp: z.number().min(0).max(10).nullish(),
  rating_imdb: z.number().min(0).max(10).nullish(),
  poster_url: z.string().max(500).nullish(),
  backdrop_url: z.string().max(500).nullish(),
  trailer_url: z.string().max(500).nullish(),
  trailer_url_4k: z.string().max(500).nullish(),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#7C5CFF'),
  accent2: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#22D3EE'),
  is_premiere: z.boolean().default(false),
  is_active: z.boolean().default(true),
});
const MOVIE_FIELDS = Object.keys(movieBody.shape);

admin.get('/admin/movies', ...adminOnly, wrap(async (_req, res) => {
  res.json((await pool.query('SELECT * FROM movies ORDER BY id DESC')).rows);
}));
admin.post('/admin/movies', ...adminOnly, wrap(async (req, res) => {
  const b = movieBody.parse(req.body);
  const cols = MOVIE_FIELDS;
  const { rows } = await pool.query(
    `INSERT INTO movies (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`,
    cols.map((c) => (b as any)[c] ?? null),
  );
  await clearCache();
  res.status(201).json(rows[0]);
}));
admin.put('/admin/movies/:id', ...adminOnly, wrap(async (req, res) => {
  const b = movieBody.parse(req.body);
  const cols = MOVIE_FIELDS;
  const { rows } = await pool.query(
    `UPDATE movies SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(',')} WHERE id = $1 RETURNING *`,
    [Number(req.params.id), ...cols.map((c) => (b as any)[c] ?? null)],
  );
  if (!rows[0]) throw new HttpError(404, 'Фильм не найден');
  await clearCache();
  res.json(rows[0]);
}));
admin.delete('/admin/movies/:id', ...adminOnly, wrap(async (req, res) => {
  // Если на фильм нет ссылок (сеансов/билетов) — удаляем запись физически.
  // Если есть (история продаж) — прячем с афиши (is_active = false), чтобы не потерять заказы и отчётность.
  const id = Number(req.params.id);
  let softDeleted = false;
  try {
    const r = await pool.query('DELETE FROM movies WHERE id = $1', [id]);
    if (!r.rowCount) throw new HttpError(404, 'Фильм не найден');
  } catch (e: any) {
    if (e.code !== '23503') throw e;
    await pool.query('UPDATE movies SET is_active = false WHERE id = $1', [id]);
    softDeleted = true;
  }
  await clearCache();
  res.json({ ok: true, softDeleted });
}));

// ───────── Залы и схема мест ─────────
admin.get('/admin/halls', ...adminOnly, wrap(async (_req, res) => {
  res.json((await pool.query(`SELECT h.*, (SELECT count(*) FROM seats WHERE hall_id = h.id)::int AS seats FROM halls h ORDER BY h.id`)).rows);
}));
admin.post('/admin/halls', ...adminOnly, wrap(async (req, res) => {
  const b = z.object({ name: z.string().min(1).max(80), format: z.enum(['2D', '3D', 'IMAX', 'VIP']) }).parse(req.body);
  res.status(201).json((await pool.query('INSERT INTO halls (name, format) VALUES ($1,$2) RETURNING *', [b.name, b.format])).rows[0]);
}));
admin.get('/admin/halls/:id/layout', ...adminOnly, wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id, row_label AS row, number, category, x::float AS x, y::float AS y FROM seats WHERE hall_id = $1 ORDER BY y, x`, [Number(req.params.id)]);
  res.json(rows);
}));
admin.put('/admin/halls/:id/layout', ...adminOnly, wrap(async (req, res) => {
  const hallId = Number(req.params.id);
  const b = z.object({
    name: z.string().min(1).max(80).optional(), format: z.enum(['2D', '3D', 'IMAX', 'VIP']).optional(),
    seats: z.array(z.object({
      row: z.string().min(1).max(4), number: z.number().int().min(1).max(99), category: z.enum(['standard', 'vip', 'sofa']),
      x: z.number().min(0).max(80), y: z.number().min(0).max(60),
    })).min(1).max(600),
  }).parse(req.body);
  const keys = new Set(b.seats.map((s) => `${s.row}:${s.number}`));
  if (keys.size !== b.seats.length) throw new HttpError(400, 'Повторяющиеся ряд/место');
  await tx(async (c) => {
    // Схему можно менять, пока в зале нет проданных билетов на будущие сеансы
    const sold = await c.query(
      `SELECT 1 FROM tickets t JOIN shows sh ON sh.id = t.show_id
        WHERE sh.hall_id = $1 AND t.status IN ('valid','used') AND sh.ends_at > now() LIMIT 1`, [hallId]);
    if (sold.rowCount) throw new HttpError(409, 'В зале есть проданные билеты на будущие сеансы — схему менять нельзя');
    const hist = await c.query('SELECT 1 FROM tickets t JOIN seats s ON s.id = t.seat_id WHERE s.hall_id = $1 LIMIT 1', [hallId]);
    if (hist.rowCount) {
      // История продаж ссылается на места: обновляем существующие по (ряд, место), лишние не удаляем, а переносим за схему
      throw new HttpError(409, 'У зала есть история продаж: создайте новый зал вместо изменения схемы');
    }
    await c.query('DELETE FROM seats WHERE hall_id = $1', [hallId]);
    for (const s of b.seats) {
      await c.query('INSERT INTO seats (hall_id, row_label, number, category, x, y) VALUES ($1,$2,$3,$4,$5,$6)', [hallId, s.row, s.number, s.category, s.x, s.y]);
    }
    await c.query('UPDATE halls SET capacity = $2, name = COALESCE($3, name), format = COALESCE($4, format) WHERE id = $1', [hallId, b.seats.length, b.name ?? null, b.format ?? null]);
  });
  await clearCache();
  res.json({ ok: true, seats: b.seats.length });
}));

// ───────── Сеансы ─────────
async function writePrices(db: { query: any }, showId: number, p: Record<string, number>) {
  for (const [cat, price] of Object.entries(p)) {
    await db.query(
      'INSERT INTO show_prices (show_id, category, price) VALUES ($1,$2,$3) ON CONFLICT (show_id, category) DO UPDATE SET price = EXCLUDED.price',
      [showId, cat, price]);
  }
}

admin.get('/admin/shows', ...adminOnly, wrap(async (req, res) => {
  const q = z.object({ from: z.string().datetime().optional(), to: z.string().datetime().optional() }).parse(req.query);
  const { rows } = await pool.query(
    `SELECT sh.id, sh.movie_id AS "movieId", sh.hall_id AS "hallId", sh.starts_at AS "startsAt", sh.ends_at AS "endsAt",
            sh.language, sh.dubbed, sh.format, sh.status, m.title, h.name AS hall,
            (SELECT count(*) FROM tickets t WHERE t.show_id = sh.id AND t.status IN ('valid','used'))::int AS sold,
            (SELECT json_object_agg(category, price) FROM show_prices WHERE show_id = sh.id) AS prices
       FROM shows sh JOIN movies m ON m.id = sh.movie_id JOIN halls h ON h.id = sh.hall_id
      WHERE sh.starts_at >= COALESCE($1::timestamptz, now() - interval '1 day') AND sh.starts_at < COALESCE($2::timestamptz, now() + interval '14 days')
      ORDER BY sh.starts_at`, [q.from ?? null, q.to ?? null]);
  res.json(rows);
}));

const showBody = z.object({
  movieId: z.number().int(), hallId: z.number().int(), startsAt: z.string().datetime(),
  language: z.string().max(5).default('ru'), dubbed: z.boolean().default(false),
  prices: z.object({ standard: z.number().int().min(0), vip: z.number().int().min(0), sofa: z.number().int().min(0) }).optional(),
});

admin.post('/admin/shows', ...adminOnly, wrap(async (req, res) => {
  const b = showBody.parse(req.body);
  const start = new Date(b.startsAt);
  const out = await tx(async (c) => {
    const m = await c.query('SELECT duration_min FROM movies WHERE id = $1', [b.movieId]);
    const h = await c.query('SELECT format FROM halls WHERE id = $1', [b.hallId]);
    if (!m.rows[0] || !h.rows[0]) throw new HttpError(404, 'Фильм или зал не найден');
    const end = new Date(start.getTime() + (m.rows[0].duration_min + config.cleaningBufferMin) * 60000);
    const r = await c.query(
      `INSERT INTO shows (movie_id, hall_id, starts_at, ends_at, language, dubbed, format) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [b.movieId, b.hallId, start, end, b.language, b.dubbed, h.rows[0].format]);
    await writePrices(c, r.rows[0].id, b.prices ?? (await computePrices(c, start, h.rows[0].format)));
    return r.rows[0].id as number;
  });
  await clearCache();
  res.status(201).json({ id: out });
}));

admin.patch('/admin/shows/:id', ...adminOnly, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const b = showBody.partial().parse(req.body);
  await tx(async (c) => {
    const cur = (await c.query('SELECT * FROM shows WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!cur) throw new HttpError(404, 'Сеанс не найден');
    const sold = (await c.query(`SELECT count(*)::int AS n FROM tickets WHERE show_id = $1 AND status IN ('valid','used')`, [id])).rows[0].n;
    const moving = (b.startsAt && new Date(b.startsAt).getTime() !== new Date(cur.starts_at).getTime()) || (b.hallId && b.hallId !== cur.hall_id) || (b.movieId && b.movieId !== cur.movie_id);
    if (sold && moving) throw new HttpError(409, 'На сеанс проданы билеты: переносить, менять зал или фильм нельзя');
    const movieId = b.movieId ?? cur.movie_id, hallId = b.hallId ?? cur.hall_id;
    const start = b.startsAt ? new Date(b.startsAt) : new Date(cur.starts_at);
    const m = (await c.query('SELECT duration_min FROM movies WHERE id = $1', [movieId])).rows[0];
    const h = (await c.query('SELECT format FROM halls WHERE id = $1', [hallId])).rows[0];
    if (!m || !h) throw new HttpError(404, 'Фильм или зал не найден');
    const end = new Date(start.getTime() + (m.duration_min + config.cleaningBufferMin) * 60000);
    await c.query(
      `UPDATE shows SET movie_id=$2, hall_id=$3, starts_at=$4, ends_at=$5, language=$6, dubbed=$7, format=$8 WHERE id=$1`,
      [id, movieId, hallId, start, end, b.language ?? cur.language, b.dubbed ?? cur.dubbed, h.format]);
    if (b.prices) await writePrices(c, id, b.prices);
    else if (moving) await writePrices(c, id, await computePrices(c, start, h.format));
  });
  await clearCache();
  res.json({ ok: true });
}));

admin.put('/admin/shows/:id/prices', ...adminOnly, wrap(async (req, res) => {
  const p = z.object({ standard: z.number().int().min(0), vip: z.number().int().min(0), sofa: z.number().int().min(0) }).parse(req.body);
  await writePrices(pool, Number(req.params.id), p);
  await clearCache();
  res.json({ ok: true });
}));

/** Пересчитать цены сеансов по правилам (только сеансы без проданных билетов) */
admin.post('/admin/shows/reprice', ...adminOnly, wrap(async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT sh.id, sh.starts_at, sh.format FROM shows sh WHERE sh.status = 'scheduled' AND sh.starts_at > now()
        AND NOT EXISTS (SELECT 1 FROM tickets t WHERE t.show_id = sh.id AND t.status IN ('valid','used'))`);
  for (const s of rows) await writePrices(pool, s.id, await computePrices(pool, s.starts_at, s.format));
  await clearCache();
  res.json({ updated: rows.length });
}));

admin.delete('/admin/shows/:id', ...adminOnly, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const sold = await pool.query(`SELECT 1 FROM tickets WHERE show_id = $1 AND status IN ('valid','used') LIMIT 1`, [id]);
  if (sold.rowCount) throw new HttpError(409, 'На сеанс проданы билеты: сначала оформите возвраты');
  await pool.query(`UPDATE shows SET status = 'cancelled' WHERE id = $1`, [id]);
  await clearCache();
  res.json({ ok: true });
}));

// ───────── Правила цен и промокоды ─────────
const ruleBody = z.object({
  name: z.string().min(1).max(80), weekdays: z.array(z.number().int().min(0).max(6)).nullable().default(null),
  time_from: z.string().regex(/^\d{2}:\d{2}$/).nullable().default(null), time_to: z.string().regex(/^\d{2}:\d{2}$/).nullable().default(null),
  hall_format: z.enum(['2D', '3D', 'IMAX', 'VIP']).nullable().default(null), multiplier: z.number().min(0.1).max(5),
});
admin.get('/admin/pricing', ...adminOnly, wrap(async (_req, res) => {
  res.json({ base: BASE_PRICES, rules: (await pool.query('SELECT * FROM pricing_rules ORDER BY id')).rows });
}));
admin.post('/admin/pricing', ...adminOnly, wrap(async (req, res) => {
  const b = ruleBody.parse(req.body);
  res.status(201).json((await pool.query(
    'INSERT INTO pricing_rules (name, weekdays, time_from, time_to, hall_format, multiplier) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
    [b.name, b.weekdays, b.time_from, b.time_to, b.hall_format, b.multiplier])).rows[0]);
}));
admin.delete('/admin/pricing/:id', ...adminOnly, wrap(async (req, res) => {
  await pool.query('DELETE FROM pricing_rules WHERE id = $1', [Number(req.params.id)]);
  res.json({ ok: true });
}));

const promoBody = z.object({
  code: z.string().trim().min(3).max(40), type: z.enum(['percent', 'fixed']), value: z.number().int().min(1).max(1_000_000),
  valid_from: z.string().datetime().nullish(), valid_to: z.string().datetime().nullish(), usage_limit: z.number().int().min(1).nullish(),
  is_active: z.boolean().default(true),
});
admin.get('/admin/promocodes', ...adminOnly, wrap(async (_req, res) => {
  res.json((await pool.query('SELECT * FROM promocodes ORDER BY id DESC')).rows);
}));
admin.post('/admin/promocodes', ...adminOnly, wrap(async (req, res) => {
  const b = promoBody.refine((v) => v.type !== 'percent' || v.value <= 100, 'Процент не больше 100').parse(req.body);
  res.status(201).json((await pool.query(
    'INSERT INTO promocodes (code, type, value, valid_from, valid_to, usage_limit, is_active) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
    [b.code.toUpperCase(), b.type, b.value, b.valid_from ?? null, b.valid_to ?? null, b.usage_limit ?? null, b.is_active])).rows[0]);
}));
admin.patch('/admin/promocodes/:id', ...adminOnly, wrap(async (req, res) => {
  const b = z.object({ is_active: z.boolean() }).parse(req.body);
  await pool.query('UPDATE promocodes SET is_active = $2 WHERE id = $1', [Number(req.params.id), b.is_active]);
  res.json({ ok: true });
}));

// ───────── Пользователи и письма ─────────
admin.get('/admin/users', ...adminOnly, wrap(async (req, res) => {
  const f = z.object({
    q: z.string().trim().max(100).default(''),
    role: z.enum(['', 'user', 'admin', 'controller']).default(''),
    sort: z.enum(['createdAt', 'name', 'email', 'role', 'loyaltyPoints', 'orders', 'spent']).default('createdAt'),
    dir: z.enum(['asc', 'desc']).default('desc'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }).parse(req.query);
  // сортировка только по белому списку колонок — значение подставляется в SQL как есть
  const col = { createdAt: 'u.created_at', name: "lower(u.name)", email: 'lower(coalesce(u.email, u.phone))', role: 'u.role', loyaltyPoints: 'u.loyalty_points', orders: 'orders', spent: 'spent' }[f.sort];
  const where: string[] = []; const args: unknown[] = [];
  if (f.q) { args.push('%' + f.q.replace(/[\\%_]/g, (m) => '\\' + m) + '%'); where.push(`(u.email ILIKE $${args.length} OR u.phone ILIKE $${args.length} OR u.name ILIKE $${args.length})`); }
  if (f.role) { args.push(f.role); where.push(`u.role = $${args.length}`); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = (await pool.query(`SELECT count(*)::int AS n FROM users u ${w}`, args)).rows[0].n;
  args.push(f.limit, (f.page - 1) * f.limit);
  const items = (await pool.query(
    `SELECT u.id, u.email, u.phone, u.name, u.role, u.loyalty_points AS "loyaltyPoints", u.created_at AS "createdAt",
            COALESCE(o.cnt, 0)::int AS orders, COALESCE(o.sum, 0)::int AS spent
       FROM users u
       LEFT JOIN (SELECT user_id, count(*) AS cnt, sum(total) AS sum FROM orders WHERE status = 'paid' GROUP BY user_id) o ON o.user_id = u.id
       ${w} ORDER BY ${col} ${f.dir === 'asc' ? 'ASC' : 'DESC'} NULLS LAST, u.id LIMIT $${args.length - 1} OFFSET $${args.length}`, args)).rows;
  res.json({ items, total, page: f.page, pages: Math.max(1, Math.ceil(total / f.limit)) });
}));
admin.patch('/admin/users/:id/role', ...adminOnly, wrap(async (req, res) => {
  const b = z.object({ role: z.enum(['user', 'admin', 'controller']) }).parse(req.body);
  if (req.params.id === req.user!.id && b.role !== 'admin') throw new HttpError(400, 'Нельзя снять права администратора с самого себя');
  await pool.query('UPDATE users SET role = $2 WHERE id = $1', [req.params.id, b.role]);
  res.json({ ok: true });
}));
admin.get('/admin/outbox', ...adminOnly, wrap(async (_req, res) => {
  res.json((await pool.query('SELECT id, kind, to_addr AS "to", subject, attachments, created_at AS "createdAt" FROM outbox ORDER BY id DESC LIMIT 50')).rows);
}));

// ───────── Аналитика ─────────
admin.get('/admin/analytics', ...adminOnly, wrap(async (req, res) => {
  const days = z.coerce.number().int().min(1).max(365).default(30).parse(req.query.days);
  const tz = config.timezone;
  const [summary, byDay, topMovies, occupancy, byHour] = await Promise.all([
    pool.query(
      `SELECT COALESCE(sum(o.total),0)::int AS revenue, count(*)::int AS orders,
              COALESCE((SELECT count(*) FROM tickets t JOIN orders o2 ON o2.id = t.order_id
                         WHERE o2.status = 'paid' AND t.status IN ('valid','used') AND o2.paid_at > now() - make_interval(days => $1)),0)::int AS tickets
         FROM orders o WHERE o.status = 'paid' AND o.paid_at > now() - make_interval(days => $1)`, [days]),
    pool.query(
      `SELECT (o.paid_at AT TIME ZONE $2)::date::text AS day, sum(o.total)::int AS revenue, count(*)::int AS orders
         FROM orders o WHERE o.status = 'paid' AND o.paid_at > now() - make_interval(days => $1) GROUP BY 1 ORDER BY 1`, [days, tz]),
    pool.query(
      `SELECT m.id, m.title, count(t.id)::int AS tickets, COALESCE(sum(t.price),0)::int AS revenue
         FROM tickets t JOIN shows sh ON sh.id = t.show_id JOIN movies m ON m.id = sh.movie_id JOIN orders o ON o.id = t.order_id
        WHERE t.status IN ('valid','used') AND o.paid_at > now() - make_interval(days => $1)
        GROUP BY m.id ORDER BY tickets DESC LIMIT 8`, [days]),
    pool.query(
      `SELECT h.name AS hall, count(DISTINCT sh.id)::int AS shows,
              COALESCE(round(100.0 * count(t.id) / NULLIF(count(DISTINCT sh.id) * h.capacity, 0), 1), 0)::float AS occupancy
         FROM halls h LEFT JOIN shows sh ON sh.hall_id = h.id AND sh.status = 'scheduled' AND sh.starts_at < now() AND sh.starts_at > now() - make_interval(days => $1)
         LEFT JOIN tickets t ON t.show_id = sh.id AND t.status IN ('valid','used')
        GROUP BY h.id ORDER BY h.id`, [days]),
    pool.query(
      `SELECT extract(hour FROM sh.starts_at AT TIME ZONE $2)::int AS hour, count(t.id)::int AS tickets
         FROM tickets t JOIN shows sh ON sh.id = t.show_id JOIN orders o ON o.id = t.order_id
        WHERE t.status IN ('valid','used') AND o.paid_at > now() - make_interval(days => $1) GROUP BY 1 ORDER BY 1`, [days, tz]),
  ]);
  res.json({ days, summary: summary.rows[0], byDay: byDay.rows, topMovies: topMovies.rows, occupancy: occupancy.rows, byHour: byHour.rows });
}));

// ───────── Сканер билетов на входе ─────────
type Result = 'ok' | 'already_used' | 'refunded' | 'wrong_time' | 'cancelled' | 'invalid';

scanner.post('/scanner/verify', authOptional, requireRole('controller', 'admin'), wrap(async (req, res) => {
  const { code } = z.object({ code: z.string().min(6).max(200) }).parse(req.body);
  const trimmed = code.trim();
  let where: string; let arg: string;
  if (/^\d{10}$/.test(trimmed)) { where = 't.short_code = $1'; arg = trimmed; } // штрих-код
  else {
    const v = verifyToken(trimmed);
    if (!v) return res.json({ result: 'invalid' as Result, message: 'Билет не распознан или QR устарел — обновите QR на экране' });
    where = 't.id = $1'; arg = v.ticketId;
  }
  const info = `SELECT t.id, t.status, t.used_at, s.row_label AS row, s.number, s.category, m.title, sh.starts_at AS "startsAt",
                       sh.ends_at AS "endsAt", sh.status AS "showStatus", h.name AS hall
                  FROM tickets t JOIN seats s ON s.id = t.seat_id JOIN shows sh ON sh.id = t.show_id
                  JOIN movies m ON m.id = sh.movie_id JOIN halls h ON h.id = sh.hall_id WHERE ${where}`;
  // Погашение одним атомарным UPDATE: второй проход по тому же билету невозможен
  const burned = await pool.query(
    `UPDATE tickets t SET status = 'used', used_at = now() FROM shows sh
      WHERE ${where} AND sh.id = t.show_id AND t.status = 'valid' AND sh.status = 'scheduled'
        AND now() BETWEEN sh.starts_at - interval '60 minutes' AND sh.ends_at RETURNING t.id`, [arg]);
  const { rows } = await pool.query(info, [arg]);
  const t = rows[0];
  if (!t) return res.json({ result: 'invalid' as Result, message: 'Билет не найден' });
  let result: Result = 'ok'; let message = 'Проходите';
  if (!burned.rowCount) {
    if (t.status === 'used') { result = 'already_used'; message = 'Билет уже использован'; }
    else if (t.status === 'refunded') { result = 'refunded'; message = 'Билет возвращён'; }
    else if (t.showStatus === 'cancelled') { result = 'cancelled'; message = 'Сеанс отменён'; }
    else { result = 'wrong_time'; message = 'Вход открывается за 60 минут до начала сеанса'; }
  }
  res.json({ result, message, ticket: t });
}));
