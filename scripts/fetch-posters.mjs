#!/usr/bin/env node
/**
 * Подтягивает официальные постеры и трейлеры фильмов из TMDB (themoviedb.org) и обновляет сайт.
 *
 * Запускать на вашем компьютере (нужен интернет и Node 18+), когда сайт уже запущен.
 *
 *   1. Бесплатно зарегистрируйтесь на themoviedb.org → Settings → API → получите ключ.
 *   2. Windows PowerShell:   $env:TMDB_KEY="ваш_ключ"; node scripts/fetch-posters.mjs
 *      Linux/macOS:          TMDB_KEY=ваш_ключ node scripts/fetch-posters.mjs
 *
 * Что делает: берёт список фильмов с вашего API, ищет каждый в TMDB, скачивает постер в web/public/posters/<slug>.jpg
 * и записывает ссылку на трейлер (YouTube) в карточку фильма через админский API.
 *
 * Флаги:  --dry          ничего не менять, только показать, что найдено (проверьте совпадения!)
 *         --hotlink      не скачивать файлы, а прописать в карточке прямую ссылку на постер TMDB (пересборка сайта не нужна)
 *         --no-posters   не трогать постеры      --no-trailers  не трогать трейлеры
 *         --id slug=12345  принудительно указать фильм TMDB, если автопоиск ошибся (можно несколько раз)
 *
 * Переменные: API_URL (по умолчанию http://localhost:4000/api), ADMIN_EMAIL, ADMIN_PASSWORD (демо-админ из сида).
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KEY = process.env.TMDB_KEY;
const API = (process.env.API_URL ?? 'http://localhost:4000/api').replace(/\/$/, '');
const EMAIL = process.env.ADMIN_EMAIL ?? 'admin@cinema.local';
const PASS = process.env.ADMIN_PASSWORD ?? 'admin12345';
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const forced = Object.fromEntries(args.flatMap((a, i) => (a === '--id' && args[i + 1]?.includes('=') ? [args[i + 1].split('=')] : [])));
const DRY = flag('--dry'), HOTLINK = flag('--hotlink'), NO_POSTERS = flag('--no-posters'), NO_TRAILERS = flag('--no-trailers');
const POSTERS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'public', 'posters');

if (!KEY) { console.error('Не задан TMDB_KEY. См. инструкцию в начале файла scripts/fetch-posters.mjs'); process.exit(1); }

const tmdb = async (p, params = {}) => {
  const url = new URL((process.env.TMDB_BASE ?? 'https://api.themoviedb.org/3') + p);
  const bearer = KEY.length > 40; // длинный токен v4 (eyJ…) передаём в заголовке, короткий ключ v3 — в параметре
  if (!bearer) url.searchParams.set('api_key', KEY);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const r = await fetch(url, { headers: bearer ? { Authorization: `Bearer ${KEY}` } : {} });
  if (!r.ok) throw new Error(`TMDB ${p}: HTTP ${r.status} ${r.status === 401 ? '(неверный ключ)' : ''}`);
  return r.json();
};
const api = async (method, p, body, token) => {
  const r = await fetch(API + p, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${p}: HTTP ${r.status} ${j.error ?? ''}`);
  return j;
};

const yearOf = (d) => (d ? Number(String(d).slice(0, 4)) : null);
async function findMovie(m) {
  if (forced[m.slug]) return tmdb(`/movie/${forced[m.slug]}`);
  const res = (await tmdb('/search/movie', { query: m.original_title || m.title, include_adult: 'false' })).results ?? [];
  const withPoster = res.filter((x) => x.poster_path);
  const near = withPoster.filter((x) => m.year && Math.abs((yearOf(x.release_date) ?? 0) - m.year) <= 1);
  // среди подходящих по году берём самый популярный; если по году никого — самый популярный вообще
  const pick = (near.length ? near : withPoster).sort((a, b) => b.popularity - a.popularity)[0];
  return pick ?? null;
}
async function findTrailer(id) {
  const vids = (await tmdb(`/movie/${id}/videos`)).results ?? [];
  const yt = vids.filter((v) => v.site === 'YouTube');
  const score = (v) => (v.type === 'Trailer' ? 2 : v.type === 'Teaser' ? 1 : 0) * 10 + (v.official ? 5 : 0);
  const best = yt.filter((v) => score(v) >= 10).sort((a, b) => score(b) - score(a) || String(b.published_at).localeCompare(String(a.published_at)))[0];
  return best ? { url: `https://www.youtube.com/watch?v=${best.key}`, name: best.name, type: best.type, official: best.official } : null;
}

const token = (await api('POST', '/auth/login', { email: EMAIL, password: PASS })).token;
const movies = await api('GET', '/admin/movies', undefined, token);
console.log(`Фильмов на сайте: ${movies.length}${DRY ? ' (режим --dry: ничего не меняю)' : ''}\n`);
await fs.mkdir(path.join(POSTERS_DIR, 'generated'), { recursive: true });

for (const m of movies) {
  try {
    const found = await findMovie(m);
    if (!found) { console.log(`✗ ${m.title}: в TMDB не найден. Укажите вручную: --id ${m.slug}=<id со страницы фильма на themoviedb.org>`); continue; }
    console.log(`• ${m.title} (${m.year ?? '?'})  →  TMDB #${found.id} «${found.title}» ${found.release_date ?? ''}`);
    const patch = {};
    if (!NO_POSTERS && found.poster_path) {
      const src = `${process.env.TMDB_IMG ?? 'https://image.tmdb.org/t/p/w780'}${found.poster_path}`;
      if (HOTLINK) patch.poster_url = src;
      else if (!DRY) {
        const img = await fetch(src); if (!img.ok) throw new Error(`постер: HTTP ${img.status}`);
        const file = path.join(POSTERS_DIR, `${m.slug}.jpg`);
        await fs.copyFile(file, path.join(POSTERS_DIR, 'generated', `${m.slug}.jpg`)).catch(() => {}); // сохраняем нарисованную заглушку
        await fs.writeFile(file, Buffer.from(await img.arrayBuffer()));
        patch.poster_url = `/posters/${m.slug}.jpg`;
      }
      console.log(`    постер: ${HOTLINK ? 'ссылка' : 'файл'} ${src}`);
    }
    if (!NO_TRAILERS) {
      const t = await findTrailer(found.id);
      if (t) { patch.trailer_url = t.url; console.log(`    трейлер: ${t.url}  («${t.name}», ${t.type}${t.official ? ', official' : ''})`); }
      else console.log('    трейлер: в TMDB нет, оставляю прежний');
    }
    if (!DRY && Object.keys(patch).length) {
      // PUT заменяет карточку целиком, поэтому отправляем все поля, убрав null (сервер подставит значения по умолчанию)
      const body = Object.fromEntries(Object.entries({ ...m, ...patch }).filter(([, v]) => v !== null && v !== undefined));
      for (const k of ['rating_kp', 'rating_imdb']) if (typeof body[k] === 'string') body[k] = Number(body[k]);
      await api('PUT', `/admin/movies/${m.id}`, body, token);
    }
  } catch (e) { console.log(`✗ ${m.title}: ${e.message}`); }
}
console.log(`\nГотово. ${DRY ? 'Это был пробный запуск: проверьте, что названия совпали с вашими фильмами, затем запустите без --dry.' : HOTLINK ? 'Обновите страницу сайта (Ctrl+F5).' : 'Постеры скачаны в web/public/posters/. Чтобы они появились в Docker: docker compose up -d --build web, затем Ctrl+F5. Трейлеры уже обновлены.'}`);
console.log('Данные и изображения: TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.');
