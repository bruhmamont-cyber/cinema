import Redis from 'ioredis';
import { config } from './config';

export const redis = new Redis(config.redisUrl, { maxRetriesPerRequest: 3 });

/** Кэш-обёртка с префиксом cache: (сбрасывается целиком при изменении расписания) */
export async function cached<T>(key: string, ttlSec: number, fn: () => Promise<T>): Promise<T> {
  const k = `cache:${key}`;
  const hit = await redis.get(k).catch(() => null);
  if (hit) return JSON.parse(hit);
  const v = await fn();
  await redis.set(k, JSON.stringify(v), 'EX', ttlSec).catch(() => {});
  return v;
}

export async function clearCache() {
  const keys: string[] = [];
  for await (const batch of redis.scanStream({ match: 'cache:*', count: 200 })) keys.push(...(batch as string[]));
  if (keys.length) await redis.del(...keys);
}

/** Фиксированное окно: не более `max` запросов за `windowSec` на ключ */
export async function hit(key: string, max: number, windowSec: number): Promise<boolean> {
  const k = `rl:${key}`;
  const n = await redis.incr(k);
  if (n === 1) await redis.expire(k, windowSec);
  return n <= max;
}
