import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { Redis } from 'ioredis';
import { config } from './config';
import { redis } from './redis';
import { getShowState } from './holds';

let io: Server | null = null;

const room = (showId: number) => `show:${showId}`;
const mineRoom = (showId: number, sessionId: string) => `mine:${showId}:${sessionId}`;

export function initRealtime(server: HttpServer) {
  io = new Server(server, { cors: { origin: config.webOrigins }, transports: ['websocket', 'polling'] });

  io.on('connection', (socket) => {
    socket.on('show:join', async (p: { showId: number; sessionId?: string }) => {
      const showId = Number(p?.showId);
      if (!Number.isInteger(showId)) return;
      socket.data.showId = showId;
      await socket.join(room(showId));
      if (p.sessionId) await socket.join(mineRoom(showId, String(p.sessionId)));
      socket.emit('seats:snapshot', await snapshotFor(showId, p.sessionId));
    });
    socket.on('show:leave', (p: { showId: number }) => socket.leave(room(Number(p?.showId))));
  });

  // Освобождение мест по истечении TTL блокировки в Redis
  redis.config('SET', 'notify-keyspace-events', 'Ex').catch(() => {});
  const sub = new Redis(config.redisUrl);
  sub.psubscribe('__keyevent@*__:expired').catch(() => {});
  sub.on('pmessage', (_p, _ch, key) => {
    const m = /^hold:(\d+):(\d+)$/.exec(key);
    if (m) emitSeats(Number(m[1]), 'released', [Number(m[2])]);
  });
  return io;
}

export async function snapshotFor(showId: number, sessionId?: string) {
  const state = await getShowState(showId);
  const held: { seatId: number; mine: boolean }[] = [];
  const sold: number[] = [];
  for (const [seatId, owner] of state) {
    if (owner === 'SOLD') sold.push(seatId);
    else held.push({ seatId, mine: !!sessionId && owner === sessionId });
  }
  return { showId, held, sold };
}

/** Рассылает событие по сеансу; владельцу брони уходит копия с mine=true, чужие session-id не раскрываются */
export function emitSeats(showId: number, kind: 'held' | 'released' | 'sold', seatIds: number[], sessionId?: string) {
  if (!io || !seatIds.length) return;
  const ev = `seat:${kind}`;
  if (sessionId) {
    io.to(room(showId)).except(mineRoom(showId, sessionId)).emit(ev, { showId, seatIds });
    io.to(mineRoom(showId, sessionId)).emit(ev, { showId, seatIds, mine: true });
  } else {
    io.to(room(showId)).emit(ev, { showId, seatIds });
  }
}
