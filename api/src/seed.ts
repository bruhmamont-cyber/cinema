import bcrypt from 'bcryptjs';
import { config } from './config';
import { migrate, pool } from './db';
import { clearCache } from './redis';
import { computePrices } from './pricing';
import { startOfLocalDay } from './time';
import { SEED_VERSION } from './seedVersion';
import { ensureDoomsdayScreening, syncRussianTitles } from './doomsday';

if (config.prod && process.env.SEED_FORCE !== '1') {
  console.error('Сидирование в production отключено (демо-пароли). Для принудительного запуска: SEED_FORCE=1');
  process.exit(1);
}
await migrate();

const reset = process.argv.includes('--reset');
const has = await pool.query('SELECT count(*)::int AS n FROM movies');
if (has.rows[0].n > 0 && !reset) {
  console.log('БД уже содержит данные. Для пересоздания: npm run db:seed -- --reset');
  await pool.end();
  process.exit(0);
}
if (reset) {
  await pool.query('TRUNCATE users, movies, halls, promocodes, pricing_rules, outbox, payment_events, settings RESTART IDENTITY CASCADE');
  const { redis } = await import('./redis');
  const keys = await redis.keys('hold:*');
  if (keys.length) await redis.del(...keys);
}

// ───────── Залы и схемы ─────────
type SeatDef = { row: string; number: number; category: 'standard' | 'vip' | 'sofa'; x: number; y: number };
const rowLetter = (i: number) => String.fromCharCode(65 + i);

function layout(rows: { count: number; cat: SeatDef['category'] }[], seatsPerRow: number, aisleAfterRow = 99): SeatDef[] {
  const out: SeatDef[] = [];
  let y = 1;
  rows.forEach((r, i) => {
    if (i === aisleAfterRow) y += 0.7;
    if (r.cat === 'sofa') {
      // диван занимает ширину двух кресел
      for (let n = 1; n <= r.count; n++) out.push({ row: rowLetter(i), number: n, category: 'sofa', x: 1.5 + (n - 1) * 2.2 + ((seatsPerRow - r.count * 2.2) / 2), y });
    } else {
      for (let n = 1; n <= r.count; n++) out.push({ row: rowLetter(i), number: n, category: r.cat, x: n + (seatsPerRow - r.count) / 2, y });
    }
    y += 1;
  });
  return out;
}

const halls = [
  { name: 'Зал 1 · Comfort', format: '2D', seats: layout([...Array(9).fill({ count: 14, cat: 'standard' }), { count: 6, cat: 'sofa' }], 14, 4) },
  { name: 'Зал 2 · IMAX', format: 'IMAX', seats: layout([...Array(6).fill({ count: 18, cat: 'standard' }), ...Array(4).fill({ count: 18, cat: 'vip' }), { count: 8, cat: 'sofa' }], 18, 5) },
  { name: 'Зал 3 · VIP Lounge', format: 'VIP', seats: layout([{ count: 8, cat: 'vip' }, { count: 8, cat: 'vip' }, { count: 4, cat: 'sofa' }, { count: 4, cat: 'sofa' }], 9) },
  { name: 'Зал 4 · 3D', format: '3D', seats: layout([...Array(6).fill({ count: 12, cat: 'standard' }), ...Array(2).fill({ count: 12, cat: 'vip' })], 12, 3) },
];
const hallIds: number[] = [];
for (const h of halls) {
  const r = await pool.query('INSERT INTO halls (name, format, capacity) VALUES ($1,$2,$3) RETURNING id', [h.name, h.format, h.seats.length]);
  hallIds.push(r.rows[0].id);
  for (const s of h.seats) {
    await pool.query('INSERT INTO seats (hall_id, row_label, number, category, x, y) VALUES ($1,$2,$3,$4,$5,$6)', [r.rows[0].id, s.row, s.number, s.category, s.x, s.y]);
  }
}

// ───────── Фильмы: реальная афиша на октябрь 2026 ─────────
// Данные (режиссёр, актёры, длительность, сюжет) взяты из Wikipedia; рейтинги Кинопоиска/IMDb не заполнены (их нет в открытых источниках на момент написания).
// Возрастные ограничения указаны ориентировочно (по рейтингу MPA/BBFC) — в Казахстане они могут отличаться; поправьте в админке.
// Постеры: положите файл web/public/posters/<slug>.jpg (см. web/public/posters/README.txt). Пока файла нет — показывается сгенерированный постер.
// Трейлеры: ссылки на YouTube (воспроизводятся встроенным плеером). Если ролик не открывается — замените ссылку в админке (Фильмы → трейлер).
const movies = [
  { slug: 'street-fighter', title: 'Street Fighter', dur: 120, age: 16, genres: ['Боевик', 'Приключения'], director: 'Китао Сакураи', cast: ['Ноа Сентинео', 'Эндрю Коджи', 'Каллина Лян', 'Джо «Роман Рейнс» Ануаи', 'Дэвид Дастмалчян', 'Коди Роудс'], year: 2026, kp: null as number | null, imdb: null as number | null, accent: '#EF4444', accent2: '#FACC15', premiere: true, formats: ['2D', 'IMAX'], dubbed: true,
    poster: '/posters/street-fighter.jpg', trailer: 'https://www.youtube.com/watch?v=e94diATcVPY',
    synopsis: 'Агент Интерпола Чунь Ли под прикрытием вербует Рю и Кена для участия в турнире, который устраивает диктатор М. Байсон. Братьям предстоит помириться и помешать планам Байсона использовать боевую силу Рю.' },
  { slug: 'other-mommy', title: 'Other Mommy', dur: 93, age: 16, genres: ['Ужасы', 'Триллер'], director: 'Роб Сэвидж', cast: ['Джессика Честейн', 'Джей Дюплас', 'Арабелла Оливия Кларк', 'Дичен Лакман', 'Ариан Моайед', 'Карен Аллен'], year: 2026, kp: null as number | null, imdb: null as number | null, accent: '#7C3AED', accent2: '#F472B6', premiere: true, formats: ['2D', 'VIP'], dubbed: true,
    poster: '/posters/other-mommy.jpg', trailer: 'https://www.youtube.com/watch?v=_mLfM3L4cLo',
    synopsis: 'Сверхъестественное существо принимает облик матери маленькой девочки и угрожает семье, поселившись в их доме. Героине Джессики Честейн придётся пойти на всё, чтобы защитить дочь от того, кто выглядит в точности как она.' },
  { slug: 'verity', title: 'Verity', dur: 117, age: 18, genres: ['Триллер', 'Драма'], director: 'Майкл Шоуолтер', cast: ['Энн Хэтэуэй', 'Дакота Джонсон', 'Джош Хартнетт', 'Исмаэль Крус Кордова', 'Брэйди Вагнер', 'Ирина Дворовенко'], year: 2026, kp: null as number | null, imdb: null as number | null, accent: '#BE123C', accent2: '#FB923C', premiere: true, formats: ['2D', 'VIP'], dubbed: true,
    poster: '/posters/verity.jpg', trailer: 'https://www.youtube.com/watch?v=c8QY7oHGJww',
    synopsis: 'Начинающую писательницу из Нью-Йорка нанимают дописать очередную книгу серии популярного автора, и она переезжает в её дом в Вермонте. Там героиня находит скрытую автобиографию, которая втягивает её в смертельно опасный заговор.' },
  { slug: 'clayface', title: 'Clayface', dur: 108, age: 18, genres: ['Ужасы', 'Фантастика'], director: 'Джеймс Уоткинс', cast: ['Том Рис Харрис', 'Наоми Акки', 'Дэвид Дэнсик', 'Макс Мингелла', 'Эдди Марсан', 'Нэнси Кэрролл'], year: 2026, kp: null as number | null, imdb: null as number | null, accent: '#57534E', accent2: '#22C55E', premiere: true, formats: ['2D', 'IMAX'], dubbed: true,
    poster: '/posters/clayface.jpg', trailer: 'https://www.youtube.com/watch?v=OF44Sa0UC1k',
    synopsis: 'Обезображенный актёр Мэтт Хаген соглашается на экспериментальную процедуру, которая должна вернуть ему лицо. Вместо этого его тело превращается в живую глину, а за ним начинает охотиться учёный Кэтлин Корр.' },
  { slug: 'resident-evil', title: 'Resident Evil', dur: 95, age: 18, genres: ['Ужасы'], director: 'Зак Креггер', cast: ['Остин Абрамс', 'Зак Черри', 'Кали Рейс', 'Пол Уолтер Хаузер', 'Джонно Уилсон'], year: 2026, kp: null as number | null, imdb: null as number | null, accent: '#DC2626', accent2: '#0EA5E9', premiere: false, formats: ['IMAX', '2D'], dubbed: true,
    poster: '/posters/resident-evil.jpg', trailer: 'https://www.youtube.com/watch?v=9Aiv1cqmH4w',
    synopsis: 'Действие разворачивается в наши дни, в альтернативной версии событий Resident Evil 2. Курьер Брайан попадает в вирусную вспышку в Раккун-Сити, где улицы заполнены заражёнными монстрами, и должен выжить.' },
  { slug: 'spider-man-brand-new-day', title: 'Spider-Man: Brand New Day', dur: 145, age: 12, genres: ['Фантастика', 'Боевик', 'Приключения'], director: 'Дестин Дэниел Креттон', cast: ['Том Холланд', 'Зендея', 'Сейди Синк', 'Джейкоб Баталон', 'Джон Бернтал', 'Флоренс Пью'], year: 2026, kp: null as number | null, imdb: null as number | null, accent: '#2563EB', accent2: '#EF4444', premiere: false, formats: ['IMAX', '3D', '2D'], dubbed: true,
    poster: '/posters/spider-man-brand-new-day.jpg', trailer: 'https://www.youtube.com/watch?v=aBlsrtxuwss',
    synopsis: 'Спустя четыре года после заклинания, стёршего о нём память мира, Питер Паркер тайно защищает Нью-Йорк и держится подальше от МиДжей и Неда. Когда появляется юная телепатка, его способности начинают меняться, и ему придётся заплатить за своё одиночество.' },
  { slug: 'practical-magic-2', title: 'Practical Magic 2', dur: 130, age: 12, genres: ['Фэнтези', 'Мелодрама'], director: 'Сюзанна Бир', cast: ['Сандра Буллок', 'Николь Кидман', 'Джоуи Кинг', 'Ли Пейс', 'Мэйси Уильямс', 'Ксоло Мариденьо'], year: 2026, kp: null as number | null, imdb: null as number | null, accent: '#9333EA', accent2: '#F59E0B', premiere: false, formats: ['2D', 'VIP'], dubbed: true,
    poster: '/posters/practical-magic-2.jpg', trailer: 'https://www.youtube.com/watch?v=MfqkEYVIY-Q',
    synopsis: 'Женщины рода Оуэнс прокляты: любой мужчина, влюбившийся в одну из них, погибает. Когда парень Кайли оказывается в коме, она крадёт Книгу Ворона и вместе с мамой и тётей отправляется в Англию, чтобы его спасти.' },
];
const movieIds: number[] = [];
for (const m of movies) {
  const r = await pool.query(
    `INSERT INTO movies (slug, title, synopsis, duration_min, age_rating, genres, director, cast_list, year, rating_kp, rating_imdb, accent, accent2, is_premiere, poster_url, trailer_url)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
    [m.slug, m.title, m.synopsis, m.dur, m.age, m.genres, m.director, m.cast, m.year, m.kp, m.imdb, m.accent, m.accent2, m.premiere, m.poster, m.trailer]);
  movieIds.push(r.rows[0].id);
}

// ───────── Правила цен, промокоды, пользователи ─────────
const rules: [string, number[] | null, string | null, string | null, string | null, number][] = [
  ['Утренний сеанс −20%', null, '09:00', '12:00', null, 0.8],
  ['Будни днём −10%', [1, 2, 3, 4], '12:00', '17:00', null, 0.9],
  ['Вечер пятницы и субботы +20%', [5, 6], '18:00', '24:00', null, 1.2],
  ['Премьерный формат IMAX +30%', null, null, null, 'IMAX', 1.3],
  ['3D +15%', null, null, null, '3D', 1.15],
  ['VIP-зал +50%', null, null, null, 'VIP', 1.5],
];
for (const r of rules) {
  await pool.query('INSERT INTO pricing_rules (name, weekdays, time_from, time_to, hall_format, multiplier) VALUES ($1,$2,$3,$4,$5,$6)', r);
}
await pool.query(`INSERT INTO promocodes (code, type, value, usage_limit) VALUES ('WELCOME10','percent',10,NULL),('KINO500','fixed',500,100)`);

const demoUsers = [
  // пароли можно задать переменными окружения (на публичном сайте обязательно задайте свои)
  ['admin@cinema.local', process.env.ADMIN_PASSWORD || 'admin12345', 'Администратор', 'admin', 0],
  ['controller@cinema.local', process.env.CONTROLLER_PASSWORD || 'control12345', 'Контролёр', 'controller', 0],
  ['user@cinema.local', 'user12345', 'Демо-зритель', 'user', 500],
] as const;
for (const [email, pass, name, role, pts] of demoUsers) {
  await pool.query('INSERT INTO users (email, password_hash, name, role, loyalty_points) VALUES ($1,$2,$3,$4,$5)', [email, await bcrypt.hash(pass, 11), name, role, pts]);
}

// Дополнительные демо-зрители (для демонстрации поиска и сортировки в админке). Пароль у всех: user12345
{
  const names = ['Айдар Нурланов', 'Алина Сергеева', 'Данияр Касымов', 'Мария Ковалёва', 'Ержан Тулегенов', 'Анастасия Орлова', 'Тимур Бекетов', 'Екатерина Лебедева', 'Нурсултан Жумабаев', 'Ольга Петрова', 'Арман Сейтказин', 'Виктория Смирнова', 'Руслан Ахметов', 'Дарья Волкова', 'Мадияр Омаров', 'Полина Морозова', 'Асель Курмангалиева', 'Кирилл Захаров', 'Гульназ Искакова', 'Илья Соколов', 'Диана Абдрахманова', 'Артём Новиков', 'Самат Ибрагимов', 'София Фёдорова', 'Бауыржан Мухаметов'];
  const translit: Record<string, string> = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ы: 'y', э: 'e', ю: 'yu', я: 'ya', ь: '', ъ: '' };
  const hash = await bcrypt.hash('user12345', 11);
  for (let i = 0; i < names.length; i++) {
    const mail = names[i].toLowerCase().split('').map((c) => translit[c] ?? (c === ' ' ? '.' : c)).join('') + '@example.kz';
    await pool.query('INSERT INTO users (email, password_hash, name, role, loyalty_points, created_at) VALUES ($1,$2,$3,$4,$5, now() - ($6 || \' days\')::interval)',
      [mail, hash, names[i], 'user', (i * 137) % 900, String(i * 3 + 1)]);
  }
}

// ───────── Расписание на 8 дней вперёд ─────────
const now = new Date();
let count = 0;
for (let day = 0; day < 8; day++) {
  const base = startOfLocalDay(now, day);
  for (let hi = 0; hi < halls.length; hi++) {
    const fmt = halls[hi].format;
    const pool_ = movies.map((m, i) => ({ m, id: movieIds[i] })).filter((x) => x.m.formats.includes(fmt));
    let cursor = 10 * 60 + (hi % 2) * 15; // минуты от полуночи
    let k = day + hi;
    while (cursor < 22 * 60 + 30) {
      const pick = pool_[k % pool_.length]; k++;
      const start = new Date(base.getTime() + cursor * 60000);
      const end = new Date(start.getTime() + (pick.m.dur + config.cleaningBufferMin) * 60000);
      cursor += pick.m.dur + config.cleaningBufferMin + 20;
      cursor = Math.ceil(cursor / 5) * 5;
      if (start <= now) continue;
      const lang = (pick.m as any).lang ?? 'ru';
      const dubbed = !!(pick.m as any).dubbed || lang === 'kk';
      const r = await pool.query(
        `INSERT INTO shows (movie_id, hall_id, starts_at, ends_at, language, dubbed, format) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [pick.id, hallIds[hi], start, end, lang, dubbed, fmt]);
      const prices = await computePrices(pool, start, fmt);
      for (const [cat, price] of Object.entries(prices)) await pool.query('INSERT INTO show_prices (show_id, category, price) VALUES ($1,$2,$3)', [r.rows[0].id, cat, price]);
      count++;
    }
  }
}

// Отзывы не сидируем: про реальные фильмы их оставляют зрители после покупки билета.

await pool.query("INSERT INTO settings (key, value) VALUES ('demo_seed_version', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [SEED_VERSION]);
await syncRussianTitles();
await ensureDoomsdayScreening();
await clearCache();
console.log(`Готово: ${halls.length} зала, ${movies.length} фильмов, ${count} сеансов.`);
console.log('Демо-доступы (только для разработки): admin@cinema.local / ' + (process.env.ADMIN_PASSWORD || 'admin12345') + ', controller@cinema.local / control12345, user@cinema.local / user12345');
await pool.end();
process.exit(0);
