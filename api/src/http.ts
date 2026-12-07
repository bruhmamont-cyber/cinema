import type { NextFunction, Request, RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import { ZodError } from 'zod';
import { config } from './config';
import { hit, redis } from './redis';

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) =>
    fn(req, res).catch(next);

export type AuthUser = { id: string; role: 'user' | 'admin' | 'controller' };
declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
    rawBody?: Buffer;
  }
}

/** Версия сессий пользователя (`pwv:<id>`): меняется при смене/сбросе пароля. Токен хранит версию, с которой выдан (claim `pv`). */
const sessionVersion = async (userId: string) => (await redis.get(`pwv:${userId}`).catch(() => null)) ?? '0';

export async function signToken(u: AuthUser) {
  return jwt.sign({ ...u, pv: await sessionVersion(u.id) }, config.jwtSecret, { expiresIn: '30d' });
}

/** Читает Bearer-токен, если он есть */
export const authOptional: RequestHandler = async (req, _res, next) => {
  const h = req.headers.authorization;
  if (h?.startsWith('Bearer ')) {
    try {
      const p = jwt.verify(h.slice(7), config.jwtSecret) as AuthUser & { pv?: string };
      // токен, выданный до смены пароля, несёт старую версию сессий и больше не действует (см. revokeSessions)
      if ((p.pv ?? '0') === (await sessionVersion(p.id))) req.user = { id: p.id, role: p.role };
    } catch {
      /* невалидный токен = гость */
    }
  }
  next();
};

/** После смены/сброса пароля выходим со всех устройств: меняем версию сессий. Токены, выданные ПОСЛЕ этого вызова, получают новую версию.
 *  Ключ без TTL (один маленький ключ на пользователя, сменившего пароль). Вызывать ДО выдачи нового токена. */
export async function revokeSessions(userId: string) {
  await redis.set(`pwv:${userId}`, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
}

export const requireAuth: RequestHandler = (req, _res, next) =>
  req.user ? next() : next(new HttpError(401, 'Требуется вход'));

export const requireRole =
  (...roles: AuthUser['role'][]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'Требуется вход'));
    if (!roles.includes(req.user.role)) return next(new HttpError(403, 'Недостаточно прав'));
    next();
  };

export const limit =
  (name: string, max: number, windowSec: number): RequestHandler =>
  async (req, _res, next) => {
    try {
      const ok = await hit(`${name}:${req.ip}`, max, windowSec);
      next(ok ? undefined : new HttpError(429, 'Слишком много запросов, попробуйте позже'));
    } catch {
      next(); // Redis недоступен — не блокируем
    }
  };

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({ error: 'Некорректные данные', details: err.flatten() });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, code: err.code });
  if (err?.code === '23P01') return res.status(409).json({ error: 'Зал занят в это время', code: 'overlap' });
  if (err?.code === '23505') return res.status(409).json({ error: 'Запись уже существует', code: 'duplicate' });
  console.error(err);
  res.status(500).json({ error: 'Внутренняя ошибка сервера' });
}
