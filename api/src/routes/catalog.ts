import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db';
import { cached } from '../redis';
import { HttpError, authOptional, requireAuth, wrap } from '../http';
import { dateRange } from '../time';
import { getShowState } from '../holds';

export const catalog = Router();

const MOVIE_COLS = `m.id, m.slug, m.title, m.original_title, m.synopsis, m.duration_min, m.age_rating, m.genres, m.director,
  m.cast_list, m.year, m.rating_kp, m.rating_imdb, m.poster_url, m.backdrop_url, m.trailer_url, m.trailer_url_4k,
  m.accent, m.accent2, m.is_premiere`;

catalog.get('/meta', wrap(async (_req, res) => {
  const data = await cached('meta', 300, async () => {
    const g = await pool.query(`SELECT DISTINCT unnest(genres) AS g FROM movies WHERE is_active ORDER BY 1`);
    return { genres: g.rows.map((r) => r.g), formats: ['2D', '3D', 'IMAX', 'VIP'], languages: ['ru', 'kk', 'en'] };
  });
  res.json(data);
}));

const listQuery = z.object({
  date: z.string().optional(),
  genre: z.string().optional(),
  format: z.string().optional(),
  lang: z.string().optional(),
  dubbed: z.enum(['0', '1']).optional(),
  age: z.coerce.number().int().min(0).max(21).optional(),
  q: z.string().max(80).optional(),
  sort: z.enum(['rating', 'title', 'soon', 'price']).optional(),
});

const SORTS = {
  rating: 'm.is_premiere DESC, m.rating_kp DESC NULLS LAST, m.title',
  title: 'm.title',
  soon: 'min(sh.starts_at), m.title',
  price: 'min((SELECT min(price) FROM show_prices WHERE show_id = sh.id)), m.title',
} as const;

/** Афиша: фильмы, у которых есть сеансы по фильтрам; в каждом — время ближайших сеансов и минимальная цена */
catalog.get('/movies', wrap(async (req, res) => {
  const q = listQuery.parse(req.query);
  const range = dateRange(q.date) ?? [new Date(), new Date(Date.now() + 45 * 864e5)];
  const key = `movies:${JSON.stringify([q, Math.floor(Date.now() / 30000)])}`;
  const data = await cached(key, 30, async () => {
    const { rows } = await pool.query(
      `SELECT ${MOVIE_COLS},
              json_agg(json_build_object('id', sh.id, 'startsAt', sh.starts_at, 'format', sh.format, 'language', sh.language,
                'dubbed', sh.dubbed, 'hall', h.name, 'minPrice', (SELECT min(price) FROM show_prices WHERE show_id = sh.id))
                ORDER BY sh.starts_at) AS shows
         FROM movies m
         JOIN shows sh ON sh.movie_id = m.id AND sh.status = 'scheduled' AND sh.starts_at >= $1 AND sh.starts_at < $2
         JOIN halls h ON h.id = sh.hall_id
        WHERE m.is_active
          AND ($3::text IS NULL OR $3 = ANY(m.genres))
          AND ($4::text IS NULL OR sh.format = $4)
          AND ($5::text IS NULL OR sh.language = $5)
          AND ($6::boolean IS NULL OR sh.dubbed = $6)
          AND ($7::int IS NULL OR m.age_rating <= $7)
          AND ($8::text IS NULL OR m.title ILIKE '%' || $8 || '%' OR m.original_title ILIKE '%' || $8 || '%'
               OR m.director ILIKE '%' || $8 || '%' OR array_to_string(m.cast_list, ' ') ILIKE '%' || $8 || '%')
        GROUP BY m.id ORDER BY ${SORTS[q.sort ?? 'rating']}`,
      [range[0], range[1], q.genre ?? null, q.format ?? null, q.lang ?? null, q.dubbed ? q.dubbed === '1' : null, q.age ?? null, q.q ?? null],
    );
    return rows;
  });
  res.json(data);
}));

catalog.get('/hero', wrap(async (_req, res) => {
  const data = await cached('hero', 60, async () => {
    const { rows } = await pool.query(
      `SELECT ${MOVIE_COLS},
              (SELECT min(sp.price) FROM shows sh JOIN show_prices sp ON sp.show_id = sh.id
                WHERE sh.movie_id = m.id AND sh.status = 'scheduled' AND sh.starts_at > now()) AS min_price
         FROM movies m WHERE m.is_active AND m.is_premiere
          AND EXISTS (SELECT 1 FROM shows sh WHERE sh.movie_id = m.id AND sh.status = 'scheduled' AND sh.starts_at > now())
        ORDER BY (m.slug = 'avengers-doomsday') DESC, m.rating_kp DESC NULLS LAST LIMIT 6`,
    );
    return rows;
  });
  res.json(data);
}));

/** Для быстрого виджета покупки: сеансы фильма на выбранную дату */
catalog.get('/shows', wrap(async (req, res) => {
  const q = z.object({ movieId: z.coerce.number().int(), date: z.string().optional() }).parse(req.query);
  const range = dateRange(q.date) ?? [new Date(), new Date(Date.now() + 14 * 864e5)];
  const { rows } = await pool.query(
    `SELECT sh.id, sh.starts_at AS "startsAt", sh.format, sh.language, sh.dubbed, h.name AS hall,
            (SELECT min(price) FROM show_prices WHERE show_id = sh.id) AS "minPrice"
       FROM shows sh JOIN halls h ON h.id = sh.hall_id
      WHERE sh.movie_id = $1 AND sh.status = 'scheduled' AND sh.starts_at >= $2 AND sh.starts_at < $3
      ORDER BY sh.starts_at`,
    [q.movieId, range[0], range[1]],
  );
  res.json(rows);
}));

/** Посетил ли пользователь фильм: билет погашен сканером или сеанс с действующим билетом уже закончился (возвращённые не считаются) */
async function attended(userId: string, movieId: number): Promise<boolean> {
  const r = await pool.query(
    `SELECT 1 FROM tickets t JOIN orders o ON o.id = t.order_id JOIN shows sh ON sh.id = t.show_id
      WHERE o.user_id = $1 AND sh.movie_id = $2 AND (t.status = 'used' OR (t.status = 'valid' AND sh.ends_at <= now())) LIMIT 1`,
    [userId, movieId]);
  return (r.rowCount ?? 0) > 0;
}

// Фильм можно получить и по числовому id (/api/movies/3), и по slug (/api/movies/kod-orion)
catalog.get('/movies/:ref', authOptional, wrap(async (req, res) => {
  const ref = String(req.params.ref);
  const byId = /^\d{1,9}$/.test(ref);
  const { rows } = await pool.query(`SELECT ${MOVIE_COLS} FROM movies m WHERE ${byId ? 'm.id' : 'm.slug'} = $1 AND m.is_active`, [byId ? Number(ref) : ref]);
  const movie = rows[0];
  if (!movie) throw new HttpError(404, 'Фильм не найден');
  const uid = req.user?.id;
  const [shows, reviews, mine, canReview, fav] = await Promise.all([
    pool.query(
      `SELECT sh.id, sh.starts_at AS "startsAt", sh.format, sh.language, sh.dubbed, h.id AS "hallId", h.name AS hall,
              (SELECT min(price) FROM show_prices WHERE show_id = sh.id) AS "minPrice",
              h.capacity - (SELECT count(*) FROM tickets t WHERE t.show_id = sh.id AND t.status IN ('valid','used'))::int AS "freeSeats"
         FROM shows sh JOIN halls h ON h.id = sh.hall_id
        WHERE sh.movie_id = $1 AND sh.status = 'scheduled' AND sh.starts_at > now() AND sh.starts_at < now() + interval '45 days'
        ORDER BY sh.starts_at`, [movie.id]),
    pool.query(`SELECT id, author, rating, body, created_at AS "createdAt" FROM reviews WHERE movie_id = $1 ORDER BY created_at DESC LIMIT 50`, [movie.id]),
    uid ? pool.query('SELECT 1 FROM reviews WHERE movie_id = $1 AND user_id = $2', [movie.id, uid]) : null,
    uid ? attended(uid, movie.id) : false,
    uid ? pool.query('SELECT 1 FROM favorites WHERE user_id = $1 AND movie_id = $2', [uid, movie.id]) : null,
  ]);
  const avg = reviews.rows.length ? reviews.rows.reduce((s, r) => s + r.rating, 0) / reviews.rows.length : null;
  const hasReviewed = !!mine?.rowCount;
  res.json({ movie, shows: shows.rows, reviews: reviews.rows, reviewAvg: avg, hasReviewed, canReview: canReview && !hasReviewed, favorite: !!fav?.rowCount });
}));

catalog.post('/movies/:id/reviews', authOptional, requireAuth, wrap(async (req, res) => {
  const b = z.object({ rating: z.number().int().min(1).max(10), body: z.string().trim().min(3).max(2000) }).parse(req.body);
  const id = Number(req.params.id);
  // отзыв может оставить только тот, кто реально посмотрел фильм (билет погашен или сеанс закончился)
  if (!(await attended(req.user!.id, id))) throw new HttpError(403, 'Отзыв можно оставить после посещения сеанса на этот фильм');
  const u = await pool.query('SELECT name, email FROM users WHERE id = $1', [req.user!.id]);
  const author = u.rows[0].name || String(u.rows[0].email ?? 'Зритель').split('@')[0];
  try {
    const r = await pool.query('INSERT INTO reviews (movie_id, user_id, author, rating, body) VALUES ($1,$2,$3,$4,$5) RETURNING id', [id, req.user!.id, author, b.rating, b.body]);
    res.status(201).json({ id: r.rows[0].id });
  } catch (e: any) {
    if (e.code === '23505') throw new HttpError(409, 'Вы уже оставили отзыв на этот фильм');
    throw e;
  }
}));

// ───────── Избранное («Хочу посмотреть») ─────────

catalog.get('/me/favorites', authOptional, requireAuth, wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT ${MOVIE_COLS},
            (SELECT coalesce(json_agg(x), '[]'::json) FROM (
               SELECT sh.id, sh.starts_at AS "startsAt", sh.format, sh.language, sh.dubbed
                 FROM shows sh WHERE sh.movie_id = m.id AND sh.status = 'scheduled' AND sh.starts_at > now()
                ORDER BY sh.starts_at LIMIT 4) x) AS shows
       FROM favorites f JOIN movies m ON m.id = f.movie_id
      WHERE f.user_id = $1 AND m.is_active ORDER BY f.created_at DESC`, [req.user!.id]);
  res.json(rows);
}));

catalog.get('/me/favorite-ids', authOptional, requireAuth, wrap(async (req, res) => {
  const { rows } = await pool.query('SELECT movie_id FROM favorites WHERE user_id = $1', [req.user!.id]);
  res.json(rows.map((r) => r.movie_id));
}));

catalog.put('/movies/:id/favorite', authOptional, requireAuth, wrap(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  try {
    await pool.query('INSERT INTO favorites (user_id, movie_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [req.user!.id, id]);
  } catch (e: any) {
    if (e.code === '23503') throw new HttpError(404, 'Фильм не найден');
    throw e;
  }
  res.json({ ok: true, favorite: true });
}));

catalog.delete('/movies/:id/favorite', authOptional, requireAuth, wrap(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  await pool.query('DELETE FROM favorites WHERE user_id = $1 AND movie_id = $2', [req.user!.id, id]);
  res.json({ ok: true, favorite: false });
}));

catalog.get('/shows/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await pool.query(
    `SELECT sh.id, sh.starts_at AS "startsAt", sh.ends_at AS "endsAt", sh.format, sh.language, sh.dubbed, sh.status,
            h.id AS "hallId", h.name AS hall, m.id AS "movieId", m.slug, m.title, m.poster_url AS "posterUrl",
            m.age_rating AS "ageRating", m.accent, m.accent2, m.duration_min AS "durationMin"
       FROM shows sh JOIN halls h ON h.id = sh.hall_id JOIN movies m ON m.id = sh.movie_id WHERE sh.id = $1`, [id]);
  const show = rows[0];
  if (!show) throw new HttpError(404, 'Сеанс не найден');
  const prices = await pool.query('SELECT category, price FROM show_prices WHERE show_id = $1', [id]);
  res.json({ ...show, prices: Object.fromEntries(prices.rows.map((p) => [p.category, p.price])) });
}));

/** Схема зала + текущие статусы мест; дальше обновления приходят по WebSocket */
catalog.get('/shows/:id/seats', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : '';
  const { rows } = await pool.query(
    `SELECT s.id, s.row_label AS row, s.number, s.category, s.x::float AS x, s.y::float AS y
       FROM seats s JOIN shows sh ON sh.hall_id = s.hall_id WHERE sh.id = $1 ORDER BY s.y, s.x`, [id]);
  if (!rows.length) throw new HttpError(404, 'Сеанс не найден');
  const state = await getShowState(id);
  const statuses: Record<number, 'held' | 'sold' | 'mine'> = {};
  for (const [seatId, owner] of state) statuses[seatId] = owner === 'SOLD' ? 'sold' : sessionId && owner === sessionId ? 'mine' : 'held';
  res.json({ seats: rows, statuses });
}));
