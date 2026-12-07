import { config } from './config';
import { pool } from './db';
import { redis } from './redis';
import { HttpError } from './http';
import { emitSeats } from './realtime';

const key = (showId: number, seatId: number) => `hold:${showId}:${seatId}`;

/** Атомарно: все места свободны/наши → ставим все; иначе не меняем ничего (возвращает индекс конфликтного места) */
const HOLD_LUA = `
for i, k in ipairs(KEYS) do
  local v = redis.call('GET', k)
  if v and v ~= ARGV[1] then return i end
end
for i, k in ipairs(KEYS) do redis.call('SET', k, ARGV[1], 'EX', ARGV[2]) end
return 0`;

/** Снять бронь только если она наша */
const RELEASE_LUA = `
local n = 0
for i, k in ipairs(KEYS) do
  if redis.call('GET', k) == ARGV[1] then redis.call('DEL', k); n = n + 1 end
end
return n`;

/** Окончательная продажа: места наши или свободны → помечаем SOLD без TTL */
const SELL_LUA = `
for i, k in ipairs(KEYS) do
  local v = redis.call('GET', k)
  if v and v ~= ARGV[1] then return i end
end
for i, k in ipairs(KEYS) do redis.call('SET', k, 'SOLD') end
return 0`;

/** Карта seatId → владелец брони (sessionId) или 'SOLD' */
export async function getShowState(showId: number): Promise<Map<number, string>> {
  const keys: string[] = [];
  for await (const batch of redis.scanStream({ match: `hold:${showId}:*`, count: 500 })) keys.push(...(batch as string[]));
  const out = new Map<number, string>();
  if (!keys.length) return out;
  const vals = await redis.mget(...keys);
  keys.forEach((k, i) => {
    if (vals[i]) out.set(Number(k.split(':')[2]), vals[i]!);
  });
  return out;
}

async function assertShowAndSeats(showId: number, seatIds: number[]) {
  const { rows } = await pool.query(
    `SELECT s.id FROM shows sh JOIN seats s ON s.hall_id = sh.hall_id
      WHERE sh.id = $1 AND sh.status = 'scheduled' AND sh.starts_at > now() AND s.id = ANY($2::int[])`,
    [showId, seatIds],
  );
  if (rows.length !== new Set(seatIds).size) throw new HttpError(400, 'Сеанс недоступен или места не из этого зала');
}

/** Устанавливает полный набор мест сессии на сеансе (добавляет новые, снимает лишние). */
export async function setHolds(showId: number, sessionId: string, seatIdsRaw: number[]) {
  const seatIds = [...new Set(seatIdsRaw)];
  if (seatIds.length > config.maxSeatsPerOrder) throw new HttpError(400, `Не более ${config.maxSeatsPerOrder} мест за заказ`);
  if (seatIds.length) await assertShowAndSeats(showId, seatIds);

  // Общий дедлайн: бронь живёт 10 минут, но не дольше 15 минут с первого выбора
  const startKey = `holdstart:${showId}:${sessionId}`;
  await redis.set(startKey, '1', 'EX', config.holdMaxSec, 'NX');
  const remaining = Math.max(1, await redis.ttl(startKey));
  const ttl = Math.min(config.holdTtlSec, remaining);

  const state = await getShowState(showId);
  const current = [...state].filter(([, o]) => o === sessionId).map(([id]) => id);

  if (seatIds.length) {
    const conflict = (await redis.eval(HOLD_LUA, seatIds.length, ...seatIds.map((s) => key(showId, s)), sessionId, ttl)) as number;
    if (conflict) throw new HttpError(409, 'Это место уже занято другим зрителем', 'seat_taken');
  }

  const released = current.filter((id) => !seatIds.includes(id));
  if (released.length) await redis.eval(RELEASE_LUA, released.length, ...released.map((s) => key(showId, s)), sessionId);
  if (!seatIds.length) await redis.del(startKey);

  const added = seatIds.filter((id) => !current.includes(id));
  emitSeats(showId, 'held', added, sessionId);
  emitSeats(showId, 'released', released);
  return { seatIds, heldUntil: seatIds.length ? Date.now() + ttl * 1000 : null };
}

/** Места, которые сессия сейчас держит на сеансе */
export async function heldBy(showId: number, sessionId: string): Promise<number[]> {
  const state = await getShowState(showId);
  return [...state].filter(([, o]) => o === sessionId).map(([id]) => id);
}

export async function remainingSec(showId: number, sessionId: string): Promise<number> {
  const ids = await heldBy(showId, sessionId);
  if (!ids.length) return 0;
  return Math.max(0, await redis.ttl(key(showId, ids[0])));
}

/** Продлеваем бронь на время оплаты (не более holdMaxSec с начала) */
export async function extendForPayment(showId: number, sessionId: string, seatIds: number[], sec: number) {
  if (!seatIds.length) return;
  await redis.eval(HOLD_LUA, seatIds.length, ...seatIds.map((s) => key(showId, s)), sessionId, sec);
}

/** Фиксирует продажу в Redis; false — место уже у другого */
export async function markSold(showId: number, sessionId: string, seatIds: number[]): Promise<boolean> {
  const r = (await redis.eval(SELL_LUA, seatIds.length, ...seatIds.map((s) => key(showId, s)), sessionId)) as number;
  return r === 0;
}

export async function unmarkSold(showId: number, seatIds: number[]) {
  if (seatIds.length) await redis.del(...seatIds.map((s) => key(showId, s)));
}

export async function releaseSession(showId: number, sessionId: string, seatIds: number[]) {
  if (!seatIds.length) return;
  await redis.eval(RELEASE_LUA, seatIds.length, ...seatIds.map((s) => key(showId, s)), sessionId);
  emitSeats(showId, 'released', seatIds);
}

/** При старте: восстановить SOLD-ключи из PostgreSQL (на случай рестарта Redis) */
export async function rehydrateSold() {
  const { rows } = await pool.query(
    `SELECT t.show_id, t.seat_id FROM tickets t JOIN shows s ON s.id = t.show_id
      WHERE t.status IN ('valid','used') AND s.ends_at > now()`,
  );
  const pipe = redis.pipeline();
  for (const r of rows) pipe.set(key(r.show_id, r.seat_id), 'SOLD');
  await pipe.exec();
  return rows.length;
}
