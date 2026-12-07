import Redis from 'ioredis';
import { config } from './config';

export const redis = new Redis(config.redisUrl, { maxRetriesPerRequest: 3 });

// Атомарная блокировка набора мест: либо все, либо ни одного.
// KEYS = ключи мест, ARGV[1] = id сессии, ARGV[2] = TTL в секундах.
// Возвращает 0 при успехе или индекс (1-based) первого занятого другим места.
redis.defineCommand('holdSeats', {
  lua: `
    for i, k in ipairs(KEYS) do
      local v = redis.call('GET', k)
      if v and v ~= ARGV[1] then return i end
    end
    for _, k in ipairs(KEYS) do
      redis.call('SET', k, ARGV[1], 'EX', tonumber(ARGV[2]))
    end
    return 0
  `,
  numberOfKeys: -1 as any,
} as any);

// Снимает блокировки, принадлежащие данной сессии.
redis.defineCommand('releaseSeats', {
  lua: `
    local n = 0
    for _, k in ipairs(KEYS) do
      if redis.call('GET', k) == ARGV[1] then redis.call('DEL', k); n = n + 1 end
    end
    return n
  `,
  numberOfKeys: -1 as any,
} as any);

declare module 'ioredis' {
  interface RedisCommander<Context> {
    holdSeats(...args: (string | number)[]): Promise<number>;
    releaseSeats(...args: (string | number)[]): Promise<number>;
  }
}

export const holdKey = (showId: string, seatId: string) => `hold:${showId}:${seatId}`;

export async function rateLimit(key: string, limit: number, windowSec: number): Promise<boolean> {
  const k = `rl:${key}`;
  const n = await redis.incr(k);
  if (n === 1) await redis.expire(k, windowSec);
  return n <= limit;
}
