import { pool, tx } from './db';
import { computePrices } from './pricing';
import { clearCache } from './redis';

const STARTS_AT = new Date('2027-01-07T19:00:00+05:00');
const DURATION_MIN = 150;
const TRAILER = 'https://www.youtube.com/watch?v=AVjdUMbaEsA';
const CAST = ['Роберт Дауни — мл.', 'Крис Хемсворт', 'Крис Эванс', 'Патрик Стюарт', 'Иэн Маккеллен'];

/** Русские названия фильмов (оригинал — в original_title): запускается при старте и не трогает остальные данные */
export const RU_TITLES: Record<string, [string, string]> = {
  'street-fighter': ['Уличный боец', 'Street Fighter'],
  'other-mommy': ['Другая мама', 'Other Mommy'],
  'verity': ['Верити', 'Verity'],
  'clayface': ['Глиноликий', 'Clayface'],
  'resident-evil': ['Обитель зла', 'Resident Evil'],
  'spider-man-brand-new-day': ['Человек-паук: Новый день', 'Spider-Man: Brand New Day'],
  'practical-magic-2': ['Практическая магия 2', 'Practical Magic 2'],
};
export async function syncRussianTitles() {
  for (const [slug, [title, orig]] of Object.entries(RU_TITLES)) {
    await pool.query('UPDATE movies SET title = $2, original_title = $3 WHERE slug = $1 AND (title <> $2 OR original_title IS DISTINCT FROM $3)', [slug, title, orig]);
  }
  await clearCache();
}

export async function ensureDoomsdayScreening() {
  const endsAt = new Date(STARTS_AT.getTime() + DURATION_MIN * 60_000);
  const prices = await computePrices(pool, STARTS_AT, 'IMAX');
  let changed = false;
  let hasHall = false;

  await tx(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1, $2)', [20270107, 1]);
    const hall = await client.query("SELECT id FROM halls WHERE format = 'IMAX' ORDER BY id LIMIT 1");
    if (!hall.rows[0]) return;
    hasHall = true;

    let movie = await client.query(
      `INSERT INTO movies (slug, title, original_title, synopsis, duration_min, age_rating, genres, year, accent, accent2, is_premiere, poster_url, director, cast_list, trailer_url)
       VALUES ('avengers-doomsday', 'Мстители: Судный день', 'Avengers: Doomsday',
         'Герои Marvel — Мстители, Люди Икс и новые защитники Земли — сталкиваются с самым опасным противником в своей истории: Виктором фон Думом, которого играет Роберт Дауни — мл. Тор снова встречает Стива Роджерса, а миру предстоит битва, от которой зависит всё. Длительность указана предварительно.',
         $1, 12, ARRAY['Фантастика', 'Боевик', 'Приключения'], 2026, '#B91C1C', '#FACC15', true, '/posters/avengers-doomsday.jpg', 'Энтони и Джо Руссо', $2, $3)
       ON CONFLICT (slug) DO UPDATE SET synopsis = EXCLUDED.synopsis, poster_url = COALESCE(movies.poster_url, EXCLUDED.poster_url), is_premiere = true, is_active = true,
         cast_list = COALESCE(NULLIF(movies.cast_list, '{}'), EXCLUDED.cast_list), trailer_url = COALESCE(movies.trailer_url, EXCLUDED.trailer_url),
         director = COALESCE(movies.director, EXCLUDED.director) RETURNING id`,
      [DURATION_MIN, CAST, TRAILER],
    );
    if (movie.rows[0]) changed = true;
    else movie = await client.query('SELECT id FROM movies WHERE slug = $1', ['avengers-doomsday']);
    if (!movie.rows[0]) return;

    const existing = await client.query(
      "SELECT id FROM shows WHERE movie_id = $1 AND starts_at = $2 AND format = 'IMAX' AND status = 'scheduled'",
      [movie.rows[0].id, STARTS_AT],
    );
    if (existing.rows[0]) return;

    const overlap = await client.query(
      `SELECT 1 FROM shows WHERE hall_id = $1 AND status = 'scheduled'
         AND starts_at < $3 AND ends_at > $2 LIMIT 1`,
      [hall.rows[0].id, STARTS_AT, endsAt],
    );
    if (overlap.rowCount) {
      console.warn('Не удалось добавить сеанс Avengers: Doomsday: IMAX-зал занят 7 января в 19:00');
      return;
    }

    const show = await client.query(
      `INSERT INTO shows (movie_id, hall_id, starts_at, ends_at, language, dubbed, format)
       VALUES ($1, $2, $3, $4, 'ru', true, 'IMAX') RETURNING id`,
      [movie.rows[0].id, hall.rows[0].id, STARTS_AT, endsAt],
    );
    for (const [category, price] of Object.entries(prices)) {
      await client.query('INSERT INTO show_prices (show_id, category, price) VALUES ($1, $2, $3)', [show.rows[0].id, category, price]);
    }
    changed = true;
  });

  if (!hasHall) {
    console.warn('Avengers: Doomsday пока не добавлен: IMAX-зал не найден');
    return;
  }
  if (changed) await clearCache();
}