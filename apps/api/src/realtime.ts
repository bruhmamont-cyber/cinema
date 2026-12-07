import { Injectable } from '@nestjs/common';
import { WebSocketGateway, SubscribeMessage, MessageBody, ConnectedSocket, OnGatewayInit } from '@nestjs/websockets';
import { Inject } from '@nestjs/common';
import type { Server, Socket } from 'socket.io';
import { config } from './config';
import { hmac } from './common';
import { holdKey, redis } from './redis';
import { q } from './db/db';

/** Публичная метка владельца брони: не раскрывает id сессии. */
export const ownerTag = (sessionId: string) => hmac(config.jwtSecret, `tag:${sessionId}`).slice(0, 16);

@Injectable()
export class Realtime {
  server?: Server;
  emit(showId: string, event: string, payload: unknown) {
    this.server?.to(`show:${showId}`).emit(event, payload);
  }
}

export async function seatSnapshot(showId: string, sessionId?: string) {
  const [show] = await q('SELECT hall_id FROM shows WHERE id=$1', [showId]);
  if (!show) return null;
  const seats = await q<{ id: string }>('SELECT id FROM seats WHERE hall_id=$1', [show.hall_id]);
  const vals = seats.length ? await redis.mget(...seats.map((s) => holdKey(showId, s.id))) : [];
  const held: { seatId: string; by: string }[] = [];
  seats.forEach((s, i) => { if (vals[i]) held.push({ seatId: s.id, by: ownerTag(vals[i]!) }); });
  const sold = (await q<{ seat_id: string }>(
    `SELECT seat_id FROM tickets WHERE show_id=$1 AND status IN ('valid','used')`, [showId],
  )).map((r) => r.seat_id);
  return { held, sold, myTag: sessionId ? ownerTag(sessionId) : null };
}

@WebSocketGateway({ cors: { origin: config.webUrl, credentials: true } })
export class SeatsGateway implements OnGatewayInit {
  constructor(@Inject(Realtime) private rt: Realtime) {}
  afterInit(server: Server) { this.rt.server = server; }

  @SubscribeMessage('show:join')
  async join(@ConnectedSocket() sock: Socket, @MessageBody() body: { showId: string; sessionId?: string }) {
    if (!body?.showId || !/^[0-9a-f-]{36}$/.test(body.showId)) return;
    await sock.join(`show:${body.showId}`);
    const snap = await seatSnapshot(body.showId, body.sessionId);
    if (snap) sock.emit('seats:snapshot', snap);
  }

  @SubscribeMessage('show:leave')
  async leave(@ConnectedSocket() sock: Socket, @MessageBody() body: { showId: string }) {
    if (body?.showId) await sock.leave(`show:${body.showId}`);
  }
}
