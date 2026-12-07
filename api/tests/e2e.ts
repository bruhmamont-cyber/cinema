/**
 * Сквозная проверка: гонка за одно место, полный путь покупки, идемпотентность webhook'а,
 * подпись webhook'а, возврат, динамический QR и сканер, real-time события.
 * Запуск: API должен работать на API_URL (по умолчанию http://localhost:4000), БД засеяна.
 */
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { io } from 'socket.io-client';

const API = process.env.API_URL ?? 'http://localhost:4000';
const SECRET = process.env.PAYMENT_WEBHOOK_SECRET ?? 'dev-webhook-secret-change-me';

async function call(method: string, path: string, body?: unknown, token?: string, raw?: string, headers: Record<string, string> = {}) {
  const r = await fetch(API + '/api' + path, {
    method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const text = await r.text();
  let json: any; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json };
}
let passed = 0;
const ok = (name: string) => { passed++; console.log('  ✓', name); };

const login = async (email: string, password: string) => (await call('POST', '/auth/login', { email, password })).json.token as string;
const admin = await login('admin@cinema.local', 'admin12345');
const controller = await login('controller@cinema.local', 'control12345');

// Отдельный зал и сеанс «через 30 минут», чтобы не пересекаться с расписанием и попасть в окно входа
const hall = (await call('POST', '/admin/halls', { name: `Тест ${Date.now()}`, format: '2D' }, admin)).json;
const seatsDef = [1, 2, 3, 4, 5, 6].map((n) => ({ row: 'A', number: n, category: n > 4 ? 'sofa' : 'standard', x: n * 1.2, y: 1 }));
assert.equal((await call('PUT', `/admin/halls/${hall.id}/layout`, { seats: seatsDef }, admin)).status, 200);
const movies = (await call('GET', '/movies')).json;
const mk = async (startsAt: Date) => {
  const r = await call('POST', '/admin/shows', { movieId: movies[0].id, hallId: hall.id, startsAt: startsAt.toISOString() }, admin);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json.id as number;
};
const soon = await mk(new Date(Date.now() + 30 * 60_000));
const far = await mk(new Date(Date.now() + 5 * 3600_000 + 200 * 60_000));
const seats = (await call('GET', `/shows/${soon}/seats`)).json.seats as { id: number }[];
assert.equal(seats.length, 6);
console.log('Подготовка: зал', hall.id, 'сеансы', soon, far);

// ── 1. Гонка: 50 одновременных броней одного места ──
{
  const results = await Promise.all(Array.from({ length: 50 }, () =>
    call('PUT', `/shows/${soon}/holds`, { sessionId: 'race-' + randomUUID(), seatIds: [seats[0].id] })));
  const wins = results.filter((r) => r.status === 200).length;
  const lost = results.filter((r) => r.status === 409).length;
  assert.equal(wins, 1, `ожидалась ровно одна успешная бронь, получено ${wins}`);
  assert.equal(lost, 49);
  ok('50 параллельных броней одного места → ровно 1 успех, 49 отказов');
}

// ── 2. Real-time: чужая бронь приходит по WebSocket ──
{
  const sock = io(API, { transports: ['websocket'] });
  const got = new Promise<any>((res, rej) => { sock.on('seat:held', res); setTimeout(() => rej(new Error('нет seat:held за 3с')), 3000); });
  await new Promise<void>((r) => sock.on('connect', () => r()));
  sock.emit('show:join', { showId: soon, sessionId: 'watcher-' + randomUUID() });
  await new Promise((r) => sock.once('seats:snapshot', r));
  await call('PUT', `/shows/${soon}/holds`, { sessionId: 'other-' + randomUUID(), seatIds: [seats[4].id] });
  const ev = await got;
  assert.deepEqual(ev.seatIds, [seats[4].id]);
  sock.close();
  ok('WebSocket: seat:held доставлен подписчику сеанса');
}

// ── 3. Полный путь покупки + идемпотентность ──
const sid = 'buyer-' + randomUUID();
let order: any;
{
  assert.equal((await call('PUT', `/shows/${soon}/holds`, { sessionId: sid, seatIds: [seats[1].id, seats[2].id] })).status, 200);
  const o = await call('POST', '/orders', { showId: soon, sessionId: sid, seatIds: [seats[1].id, seats[2].id], email: 'buyer@example.com', promo: 'WELCOME10' });
  assert.equal(o.status, 201, JSON.stringify(o.json));
  assert.equal(o.json.discount, Math.floor(o.json.subtotal / 10));
  order = o.json;
  // 5 параллельных подтверждений оплаты = один набор билетов
  const pays = await Promise.all(Array.from({ length: 5 }, () => call('POST', `/payments/mock/${order.id}?t=${order.token}`, { result: 'success' })));
  assert.ok(pays.every((p) => p.status === 200), JSON.stringify(pays.map((p) => p.json)));
  assert.equal(pays.filter((p) => p.json.result === 'paid').length, 1);
  const v = (await call('GET', `/orders/${order.id}?t=${order.token}`)).json;
  assert.equal(v.status, 'paid');
  assert.equal(v.tickets.length, 2);
  assert.equal(v.tickets.reduce((s: number, t: any) => s + t.price, 0), order.total, 'сумма билетов = итог заказа');
  order.view = v;
  ok('Покупка со скидкой; 5 параллельных оплат дают ровно один заказ и 2 билета');
}

// ── 4. Подпись webhook'а ──
{
  const body = JSON.stringify({ orderId: order.id, paymentRef: 'pay_x1', status: 'success' });
  assert.equal((await call('POST', '/payments/webhook', undefined, undefined, body, { 'x-signature': 'bad' })).status, 401);
  const sig = createHmac('sha256', SECRET).update(body).digest('hex');
  const r = await call('POST', '/payments/webhook', undefined, undefined, body, { 'x-signature': sig });
  assert.equal(r.status, 200);
  assert.equal(r.json.result, 'already');
  ok('Webhook: неверная подпись → 401, повтор по оплаченному заказу → already');
}

// ── 5. Место продано: другая сессия не может его занять ──
{
  const r = await call('PUT', `/shows/${soon}/holds`, { sessionId: 'late-' + randomUUID(), seatIds: [seats[1].id] });
  assert.equal(r.status, 409);
  ok('Проданное место недоступно для брони');
}

// ── 6. Динамический QR и сканер ──
{
  const t = order.view.tickets[0];
  const qr = await call('GET', `/tickets/${t.id}/qr?t=${order.token}`);
  assert.equal(qr.status, 200);
  assert.ok(qr.json.url.startsWith('data:image/png'));
  assert.equal((await call('POST', '/scanner/verify', { code: qr.json.token })).status, 401, 'без входа сканер недоступен');
  const first = await call('POST', '/scanner/verify', { code: qr.json.token }, controller);
  assert.equal(first.json.result, 'ok', JSON.stringify(first.json));
  const again = await call('POST', '/scanner/verify', { code: qr.json.token }, controller);
  assert.equal(again.json.result, 'already_used');
  const byBarcode = await call('POST', '/scanner/verify', { code: order.view.tickets[1].shortCode }, controller);
  assert.equal(byBarcode.json.result, 'ok');
  const fake = await call('POST', '/scanner/verify', { code: t.id + '.123.AAAAAAAAAAAAAAAAAAAAAA' }, controller);
  assert.equal(fake.json.result, 'invalid');
  // параллельный проход по одному билету
  ok('QR/штрих-код: первый проход ok, повтор → already_used, подделка → invalid');
}

// ── 7. Возврат ──
{
  const sid2 = 'refund-' + randomUUID();
  await call('PUT', `/shows/${far}/holds`, { sessionId: sid2, seatIds: [seats[3].id] });
  const o = (await call('POST', '/orders', { showId: far, sessionId: sid2, seatIds: [seats[3].id], email: 'r@example.com' })).json;
  await call('POST', `/payments/mock/${o.id}?t=${o.token}`, { result: 'success' });
  const near = await call('POST', `/orders/${order.id}/refund?t=${order.token}`);
  assert.equal(near.status, 400, 'сеанс через 30 минут — возврат закрыт');
  const rf = await call('POST', `/orders/${o.id}/refund?t=${o.token}`);
  assert.equal(rf.status, 200, JSON.stringify(rf.json));
  const reuse = await call('PUT', `/shows/${far}/holds`, { sessionId: 'next-' + randomUUID(), seatIds: [seats[3].id] });
  assert.equal(reuse.status, 200, 'после возврата место снова свободно');
  ok('Возврат: далёкий сеанс возвращается и освобождает место, ближний — отказ');
}

// ── 8. Права доступа ──
{
  assert.equal((await call('GET', '/admin/analytics')).status, 401);
  const user = await login('user@cinema.local', 'user12345');
  assert.equal((await call('GET', '/admin/analytics', undefined, user)).status, 403);
  assert.equal((await call('GET', `/orders/${order.id}`)).status, 403, 'чужой заказ без токена недоступен');
  const a = await call('GET', '/admin/analytics?days=7', undefined, admin);
  assert.equal(a.status, 200);
  assert.ok(a.json.summary.revenue > 0);
  ok('Права: админка закрыта для гостей и зрителей; аналитика видит выручку');
}


// ── 9. Восстановление пароля ──
{
  const email = `reset-${Date.now()}@example.com`;
  const reg = await call('POST', '/auth/register', { email, password: 'oldpassword1', name: 'Reset Test' });
  assert.equal(reg.status, 201, JSON.stringify(reg.json));

  const unknown = await call('POST', '/auth/forgot', { email: `nobody-${Date.now()}@example.com` });
  const known = await call('POST', '/auth/forgot', { email });
  assert.equal(unknown.status, 200); assert.equal(known.status, 200);
  assert.equal(unknown.json.message, known.json.message, 'ответ одинаков для существующего и несуществующего email');
  assert.ok(known.json.devLink, 'в dev-режиме ссылка возвращается');
  assert.equal(unknown.json.devLink, undefined, 'для несуществующего email ссылки нет');
  const token = new URL(known.json.devLink).searchParams.get('token')!;
  const spam = await call('POST', '/auth/forgot', { email });
  assert.equal(spam.status, 200); assert.equal(spam.json.devLink, undefined, 'повторный запрос в течение минуты не создаёт новое письмо');

  assert.equal((await call('GET', `/auth/reset/check?token=${token}`)).json.valid, true);
  assert.equal((await call('GET', `/auth/reset/check?token=${'x'.repeat(43)}`)).json.valid, false);
  assert.equal((await call('POST', '/auth/reset', { token, password: 'short' })).status, 400, 'короткий пароль отклонён');
  assert.equal((await call('POST', '/auth/reset', { token: 'x'.repeat(43), password: 'newpassword1' })).status, 400, 'чужой токен отклонён');

  // двойной клик: два одновременных сброса → успех только один
  const both = await Promise.all([1, 2].map(() => call('POST', '/auth/reset', { token, password: 'newpassword1' })));
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 400], JSON.stringify(both.map((r) => r.json)));

  assert.equal((await call('POST', '/auth/login', { email, password: 'oldpassword1' })).status, 401, 'старый пароль больше не работает');
  assert.equal((await call('POST', '/auth/login', { email, password: 'newpassword1' })).status, 200, 'новый пароль работает');
  assert.equal((await call('POST', '/auth/reset', { token, password: 'another-pass1' })).status, 400, 'токен одноразовый');

  // смена пароля из кабинета
  const t = (await call('POST', '/auth/login', { email, password: 'newpassword1' })).json.token;
  assert.equal((await call('POST', '/me/password', { current: 'wrong-pass', password: 'thirdpass123' }, t)).status, 400);
  assert.equal((await call('POST', '/me/password', { current: 'newpassword1', password: 'thirdpass123' }, t)).status, 200);
  assert.equal((await call('POST', '/auth/login', { email, password: 'thirdpass123' })).status, 200);
  ok('Сброс пароля: одинаковый ответ, одноразовый токен, гонка двойного клика, смена пароля в кабинете');
}

// ── 10. CRUD (требования ЛР3): GET список, GET по id, POST, DELETE ──
{
  const list = await call('GET', '/movies');
  assert.equal(list.status, 200); assert.ok(list.json.length >= 5, 'в базе не меньше 5 фильмов');
  const one = await call('GET', `/movies/${list.json[0].id}`);
  assert.equal(one.status, 200); assert.equal(one.json.movie.id, list.json[0].id, 'GET по числовому id');
  assert.equal((await call('GET', `/movies/${list.json[0].slug}`)).status, 200, 'GET по slug');
  assert.equal((await call('GET', '/movies/99999999')).status, 404);

  const created = await call('POST', '/admin/movies', { slug: `crud-${Date.now()}`, title: 'CRUD-тест', duration_min: 90 }, admin);
  assert.equal(created.status, 201, JSON.stringify(created.json));
  assert.equal((await call('GET', `/movies/${created.json.id}`)).json.movie.title, 'CRUD-тест');
  assert.equal((await call('POST', '/admin/movies', { slug: 'x', title: 'x', duration_min: 90 })).status, 401, 'POST без входа запрещён');
  const del = await call('DELETE', `/admin/movies/${created.json.id}`, undefined, admin);
  assert.equal(del.status, 200); assert.equal(del.json.softDeleted, false, 'фильм без сеансов удаляется физически');
  assert.equal((await call('GET', `/movies/${created.json.id}`)).status, 404, 'после DELETE записи нет');
  assert.equal((await call('DELETE', '/admin/movies/99999999', undefined, admin)).status, 404);
  const withShows = await call('DELETE', `/admin/movies/${movies[0].id}`, undefined, admin);
  assert.equal(withShows.json.softDeleted, true, 'фильм с историей продаж скрывается, а не ломает заказы');
  const m0 = (await call('GET', '/admin/movies', undefined, admin)).json.find((m: any) => m.id === movies[0].id);
  await call('PUT', `/admin/movies/${movies[0].id}`, { ...m0, is_active: true }, admin); // возвращаем на афишу
  ok('CRUD: GET список, GET по id/slug, POST, DELETE (физически / мягко при связях)');
}

// ── 11. Избранное и отзывы только после посещения ──
{
  const email = `fav-${Date.now()}@example.com`;
  const reg = await call('POST', '/auth/register', { email, password: 'favpass1234', name: 'Зритель' });
  assert.equal(reg.status, 201, JSON.stringify(reg.json));
  const tok = reg.json.token as string; const mid = movies[0].id;

  assert.equal((await call('PUT', `/movies/${mid}/favorite`)).status, 401, 'избранное только после входа');
  assert.equal((await call('PUT', `/movies/${mid}/favorite`, undefined, tok)).status, 200);
  assert.equal((await call('PUT', `/movies/${mid}/favorite`, undefined, tok)).status, 200, 'повтор не ломает');
  assert.deepEqual((await call('GET', '/me/favorite-ids', undefined, tok)).json, [mid]);
  assert.equal((await call('GET', '/me/favorites', undefined, tok)).json.length, 1);
  assert.equal((await call('GET', `/movies/${mid}`, undefined, tok)).json.favorite, true);
  assert.equal((await call('DELETE', `/movies/${mid}/favorite`, undefined, tok)).status, 200);
  assert.equal((await call('GET', '/me/favorites', undefined, tok)).json.length, 0);
  assert.equal((await call('PUT', '/movies/99999999/favorite', undefined, tok)).status, 404);

  // без билета отзыв запрещён
  assert.equal((await call('GET', `/movies/${mid}`, undefined, tok)).json.canReview, false);
  assert.equal((await call('POST', `/movies/${mid}/reviews`, { rating: 8, body: 'Отлично!' }, tok)).status, 403, 'отзыв без посещения запрещён');
  // билет куплен, но не использован — всё ещё нельзя
  const hall2 = (await call('POST', '/admin/halls', { name: `Тест2 ${Date.now()}`, format: '2D' }, admin)).json;
  assert.equal((await call('PUT', `/admin/halls/${hall2.id}/layout`, { seats: seatsDef.slice(0, 2) }, admin)).status, 200);
  const sh = await call('POST', '/admin/shows', { movieId: mid, hallId: hall2.id, startsAt: new Date(Date.now() + 30 * 60_000).toISOString() }, admin);
  assert.equal(sh.status, 201, JSON.stringify(sh.json));
  const rseats = (await call('GET', `/shows/${sh.json.id}/seats`)).json.seats as { id: number }[];
  const uSid = 'rev-' + randomUUID();
  assert.equal((await call('PUT', `/shows/${sh.json.id}/holds`, { sessionId: uSid, seatIds: [rseats[0].id] })).status, 200);
  const o = await call('POST', '/orders', { showId: sh.json.id, sessionId: uSid, seatIds: [rseats[0].id], email }, tok);
  assert.equal(o.status, 201, JSON.stringify(o.json));
  assert.equal((await call('POST', `/payments/mock/${o.json.id}?t=${o.json.token}`, { result: 'success' })).status, 200);
  assert.equal((await call('POST', `/movies/${mid}/reviews`, { rating: 8, body: 'Отлично!' }, tok)).status, 403, 'купил, но не пришёл — нельзя');
  // контролёр погасил билет → можно
  const tk = (await call('GET', `/orders/${o.json.id}?t=${o.json.token}`)).json.tickets[0];
  assert.equal((await call('POST', '/scanner/verify', { code: tk.shortCode }, controller)).status, 200);
  assert.equal((await call('GET', `/movies/${mid}`, undefined, tok)).json.canReview, true);
  assert.equal((await call('POST', `/movies/${mid}/reviews`, { rating: 11, body: 'Отлично!' }, tok)).status, 400, 'оценка 1–10');
  assert.equal((await call('POST', `/movies/${mid}/reviews`, { rating: 8, body: 'Отлично!' }, tok)).status, 201);
  assert.equal((await call('POST', `/movies/${mid}/reviews`, { rating: 9, body: 'Ещё раз' }, tok)).status, 409, 'один отзыв на фильм');
  const view = (await call('GET', `/movies/${mid}`, undefined, tok)).json;
  assert.equal(view.hasReviewed, true); assert.equal(view.canReview, false);
  ok('Избранное (добавить/убрать/список) и отзывы только после посещения (1 отзыв на фильм)');
}

// ── 12. Смена пароля завершает чужие сессии ──
{
  const email = `sess-${Date.now()}@example.com`;
  const reg = await call('POST', '/auth/register', { email, password: 'first-pass-123', name: 'Сессии' });
  assert.equal(reg.status, 201);
  const login2 = await call('POST', '/auth/login', { email, password: 'first-pass-123' });
  const devA = reg.json.token as string, devB = login2.json.token as string;
  assert.equal((await call('GET', '/me', undefined, devB)).status, 200);
  assert.equal(reg.json.user.hasPassword, true);

  assert.equal((await call('POST', '/me/password', { password: 'second-pass-456' }, devA)).status, 400, 'без текущего пароля нельзя');
  assert.equal((await call('POST', '/me/password', { current: 'wrong-pass-000', password: 'second-pass-456' }, devA)).status, 400, 'неверный текущий');
  assert.equal((await call('POST', '/me/password', { current: 'first-pass-123', password: 'first-pass-123' }, devA)).status, 400, 'тот же пароль');
  const ch = await call('POST', '/me/password', { current: 'first-pass-123', password: 'second-pass-456' }, devA);
  assert.equal(ch.status, 200, JSON.stringify(ch.json));
  assert.equal((await call('GET', '/me', undefined, devB)).status, 401, 'старый токен другого устройства отозван');
  assert.equal((await call('GET', '/me', undefined, devA)).status, 401, 'старый токен этого устройства тоже отозван');
  assert.equal((await call('GET', '/me', undefined, ch.json.token)).status, 200, 'новый токен работает');

  // сброс через «забыли пароль» тоже выкидывает старые сессии
  const fg = await call('POST', '/auth/forgot', { email });
  const link = new URL(fg.json.devLink); const rt = link.searchParams.get('token');
  const rs = await call('POST', '/auth/reset', { token: rt, password: 'third-pass-789' });
  assert.equal(rs.status, 200, JSON.stringify(rs.json));
  assert.equal((await call('GET', '/me', undefined, ch.json.token)).status, 401, 'после сброса прежний токен отозван');
  assert.equal((await call('GET', '/me', undefined, rs.json.token)).status, 200);
  assert.equal((await call('POST', '/auth/login', { email, password: 'third-pass-789' })).status, 200);
  ok('Смена и сброс пароля: старые токены на всех устройствах отзываются, новый работает; пароль не повторяется');
}

console.log(`\nПройдено проверок: ${passed}`);
process.exit(0);
