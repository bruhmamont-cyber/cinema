export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

/** Считает запросы «в полёте»: если ответа нет дольше 4 секунд (бесплатный хостинг «просыпается»), сообщаем интерфейсу. */
let pending = 0; let slowTimer: ReturnType<typeof setTimeout> | null = null;
function emitSlow(v: boolean) { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('cinema:slow', { detail: v })); }
function track() {
  pending++;
  if (!slowTimer) slowTimer = setTimeout(() => emitSlow(true), 4000);
  return () => { if (--pending <= 0) { pending = 0; if (slowTimer) clearTimeout(slowTimer); slowTimer = null; emitSlow(false); } };
}

export function getToken(): string | null {
  try { return localStorage.getItem('cinema.token'); } catch { return null; }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; token?: string | null; query?: Record<string, string | number | undefined | null> } = {}): Promise<T> {
  const url = new URL(`${API_URL}/api${path}`);
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  const token = opts.token === undefined ? (typeof window !== 'undefined' ? getToken() : null) : opts.token;
  let res: Response; let text: string;
  const done = track();
  try {
    res = await fetch(url, {
      method: opts.method ?? (opts.body ? 'POST' : 'GET'),
      headers: { ...(opts.body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      cache: 'no-store',
    });
    text = await res.text();
  } catch {
    // сеть недоступна / сервер не отвечает / заблокировано CORS — вместо «Failed to fetch» показываем понятный текст
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    throw new ApiError(0, offline ? 'Нет подключения к интернету. Проверьте сеть и повторите.' : 'Не удаётся связаться с сервером. Подождите немного и повторите.', 'network');
  } finally { done(); }
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  // токен отозван (например, пароль сменили на другом устройстве) → выходим из аккаунта и в этой вкладке
  if (res.status === 401 && token && typeof window !== 'undefined') window.dispatchEvent(new Event('cinema:unauthorized'));
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Ошибка ${res.status}`, data?.code);
  return data as T;
}

/** Скачивание файла (PDF) с авторизацией: обычная ссылка не передаёт токен входа, поэтому качаем запросом и сохраняем как файл */
export async function downloadFile(path: string, filename: string, query?: Record<string, string | undefined>) {
  const url = new URL(`${API_URL}/api${path}`);
  for (const [k, v] of Object.entries(query ?? {})) if (v) url.searchParams.set(k, v);
  const token = getToken();
  let res: Response;
  try { res = await fetch(url, { headers: token ? { authorization: `Bearer ${token}` } : {}, cache: 'no-store' }); }
  catch { throw new ApiError(0, typeof navigator !== 'undefined' && navigator.onLine === false ? 'Нет подключения к интернету. Проверьте сеть и повторите.' : 'Не удаётся связаться с сервером. Подождите немного и повторите.', 'network'); }
  if (!res.ok) {
    let msg = `Ошибка ${res.status}`; try { msg = (await res.json()).error ?? msg; } catch { /* не JSON */ }
    throw new ApiError(res.status, msg);
  }
  const blob = await res.blob();
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = href; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 30_000);
}

export type Movie = {
  id: number; slug: string; title: string; original_title: string | null; synopsis: string; duration_min: number; age_rating: number;
  genres: string[]; director: string; cast_list: string[]; year: number | null; rating_kp: number | null; rating_imdb: number | null;
  poster_url: string | null; backdrop_url: string | null; trailer_url: string | null; trailer_url_4k: string | null;
  accent: string; accent2: string; is_premiere: boolean; min_price?: number | null;
  shows?: ShowLite[];
};
export type ShowLite = { id: number; startsAt: string; format: string; language: string; dubbed: boolean; hall: string; minPrice: number | null; freeSeats?: number };
