import { Body, CanActivate, Controller, ExecutionContext, ForbiddenException, Get, HttpCode, Injectable, Patch, Post, Query, Req, Res, SetMetadata, UnauthorizedException, UseGuards, Inject } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash, randomInt, randomUUID } from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from './config';
import { hmac, parse, tooMany } from './common';
import { one, q } from './db/db';
import { rateLimit, redis } from './redis';

export interface AuthUser { id: string; role: 'user' | 'admin' | 'controller'; email: string | null }

export const Roles = (...roles: string[]) => SetMetadata('roles', roles);

export function userFromReq(req: any): AuthUser | null {
  const h = req.headers.authorization as string | undefined;
  const token = req.cookies?.token ?? (h?.startsWith('Bearer ') ? h.slice(7) : undefined);
  if (!token) return null;
  try {
    const p = jwt.verify(token, config.jwtSecret) as any;
    return { id: p.sub, role: p.role, email: p.email ?? null };
  } catch { return null; }
}

/** Идентификатор гостевой сессии (cookie sid) — владелец временных блокировок мест. */
export function sessionOf(req: any, res?: any): string {
  let sid = req.cookies?.sid as string | undefined;
  if (!sid || !/^[0-9a-f-]{36}$/.test(sid)) {
    sid = randomUUID();
    res?.cookie('sid', sid, { httpOnly: true, sameSite: 'lax', secure: config.isProd, maxAge: 1000 * 60 * 60 * 24 * 30 });
    if (req.cookies) req.cookies.sid = sid;
  }
  return sid;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(Reflector) private reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const user = userFromReq(req);
    if (!user) throw new UnauthorizedException('Требуется вход');
    const roles = this.reflector.getAllAndOverride<string[]>('roles', [ctx.getHandler(), ctx.getClass()]);
    if (roles?.length && !roles.includes(user.role)) throw new ForbiddenException('Недостаточно прав');
    req.user = user;
    return true;
  }
}

function issue(res: any, u: { id: string; role: string; email: string | null }) {
  const token = jwt.sign({ sub: u.id, role: u.role, email: u.email }, config.jwtSecret, { expiresIn: '7d' });
  res.cookie('token', token, { httpOnly: true, sameSite: 'lax', secure: config.isProd, maxAge: 7 * 24 * 3600 * 1000 });
  return token;
}

const publicUser = (u: any) => ({ id: u.id, email: u.email, phone: u.phone, name: u.name, role: u.role, loyaltyPoints: u.loyalty_points });

const normPhone = (s: string) => s.replace(/[^\d+]/g, '');

@Controller('auth')
export class AuthController {
  @Post('register')
  async register(@Body() body: any, @Req() req: any, @Res({ passthrough: true }) res: any) {
    if (!(await rateLimit(`reg:${req.ip}`, 10, 3600))) throw tooMany();
    const d = parse(z.object({ email: z.string().email().toLowerCase(), password: z.string().min(8).max(100), name: z.string().max(100).default('') }), body);
    if (await one('SELECT 1 FROM users WHERE email=$1', [d.email])) throw new ForbiddenException('Email уже зарегистрирован');
    const u = await one('INSERT INTO users(email,password_hash,name) VALUES ($1,$2,$3) RETURNING *', [d.email, await bcrypt.hash(d.password, 10), d.name]);
    issue(res, u);
    return { user: publicUser(u) };
  }

  @Post('login')
  @HttpCode(200)
  async login(@Body() body: any, @Req() req: any, @Res({ passthrough: true }) res: any) {
    const d = parse(z.object({ email: z.string().email().toLowerCase(), password: z.string().max(100) }), body);
    if (!(await rateLimit(`login:${req.ip}:${d.email}`, 10, 900))) throw tooMany();
    const u = await one('SELECT * FROM users WHERE email=$1', [d.email]);
    if (!u?.password_hash || !(await bcrypt.compare(d.password, u.password_hash))) throw new UnauthorizedException('Неверный email или пароль');
    issue(res, u);
    return { user: publicUser(u) };
  }

  @Post('otp/request')
  @HttpCode(200)
  async otpRequest(@Body() body: any, @Req() req: any) {
    const d = parse(z.object({ phone: z.string().min(8).max(20).transform(normPhone) }), body);
    if (!(await rateLimit(`otp:${d.phone}`, 3, 600)) || !(await rateLimit(`otpip:${req.ip}`, 10, 600))) throw tooMany();
    const code = String(randomInt(0, 1000000)).padStart(6, '0');
    await redis.set(`otp:${d.phone}`, hmac(config.jwtSecret, `${d.phone}:${code}`), 'EX', 300);
    await redis.del(`otpfail:${d.phone}`);
    // Интеграция SMS-шлюза (Twilio, SMSC, Mobizon…) подключается здесь.
    if (!config.isProd) console.log(`[SMS dev] ${d.phone}: ${code}`);
    return { ok: true, ...(config.isProd ? {} : { devCode: code }) };
  }

  @Post('otp/verify')
  @HttpCode(200)
  async otpVerify(@Body() body: any, @Res({ passthrough: true }) res: any) {
    const d = parse(z.object({ phone: z.string().transform(normPhone), code: z.string().regex(/^\d{6}$/) }), body);
    const fails = await redis.incr(`otpfail:${d.phone}`);
    if (fails === 1) await redis.expire(`otpfail:${d.phone}`, 300);
    if (fails > 5) throw tooMany();
    const stored = await redis.get(`otp:${d.phone}`);
    if (!stored || stored !== hmac(config.jwtSecret, `${d.phone}:${d.code}`)) throw new UnauthorizedException('Неверный или просроченный код');
    await redis.del(`otp:${d.phone}`);
    const u = (await one('SELECT * FROM users WHERE phone=$1', [d.phone])) ??
      (await one('INSERT INTO users(phone) VALUES ($1) RETURNING *', [d.phone]));
    issue(res, u);
    return { user: publicUser(u) };
  }

  /** Вход через Telegram Login Widget: проверка подписи по токену бота. */
  @Post('telegram')
  @HttpCode(200)
  async telegram(@Body() body: any, @Res({ passthrough: true }) res: any) {
    if (!config.telegramBotToken) throw new ForbiddenException('Telegram-вход не настроен');
    const { hash, ...data } = body ?? {};
    const check = Object.keys(data).sort().map((k) => `${k}=${data[k]}`).join('\n');
    const secret = createHash('sha256').update(config.telegramBotToken).digest();
    const { createHmac } = await import('crypto');
    if (!hash || createHmac('sha256', secret).update(check).digest('hex') !== hash) throw new UnauthorizedException('Неверная подпись Telegram');
    if (Date.now() / 1000 - Number(data.auth_date) > 86400) throw new UnauthorizedException('Данные Telegram устарели');
    const tid = String(data.id);
    const name = [data.first_name, data.last_name].filter(Boolean).join(' ');
    const u = (await one('SELECT * FROM users WHERE telegram_id=$1', [tid])) ??
      (await one('INSERT INTO users(telegram_id,name) VALUES ($1,$2) RETURNING *', [tid, name]));
    issue(res, u);
    return { user: publicUser(u) };
  }

  /** Вход через Google: проверяем ID-токен у Google (tokeninfo) и сверяем audience. */
  @Post('google')
  @HttpCode(200)
  async google(@Body() body: any, @Res({ passthrough: true }) res: any) {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) throw new ForbiddenException('Google-вход не настроен');
    const { idToken } = parse(z.object({ idToken: z.string().min(20) }), body);
    const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
    const info: any = r.ok ? await r.json() : null;
    if (!info || info.aud !== clientId || info.email_verified !== 'true') throw new UnauthorizedException('Недействительный токен Google');
    const email = String(info.email).toLowerCase();
    const u = (await one('SELECT * FROM users WHERE email=$1', [email])) ??
      (await one('INSERT INTO users(email,name) VALUES ($1,$2) RETURNING *', [email, info.name ?? '']));
    issue(res, u);
    return { user: publicUser(u) };
  }

  @Post('logout')
  @HttpCode(200)
  logout(@Res({ passthrough: true }) res: any) {
    res.clearCookie('token');
    return { ok: true };
  }
}

@Controller('me')
@UseGuards(AuthGuard)
export class MeController {
  @Get()
  async me(@Req() req: any) {
    const u = await one('SELECT * FROM users WHERE id=$1', [req.user.id]);
    if (!u) throw new UnauthorizedException();
    return { user: publicUser(u) };
  }

  @Patch()
  async update(@Req() req: any, @Body() body: any) {
    const d = parse(z.object({ name: z.string().max(100) }), body);
    const u = await one('UPDATE users SET name=$2 WHERE id=$1 RETURNING *', [req.user.id, d.name]);
    return { user: publicUser(u) };
  }

  @Get('loyalty')
  async loyalty(@Req() req: any) {
    const u = await one('SELECT loyalty_points FROM users WHERE id=$1', [req.user.id]);
    const history = await q('SELECT delta, reason, created_at FROM loyalty_transactions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50', [req.user.id]);
    const spent = (await one(`SELECT COALESCE(SUM(total),0)::int AS s FROM orders WHERE user_id=$1 AND status='paid'`, [req.user.id]))!.s;
    const tier = spent >= 200000 ? 'Platinum' : spent >= 80000 ? 'Gold' : spent >= 20000 ? 'Silver' : 'Bronze';
    return { points: u?.loyalty_points ?? 0, tier, spent, history };
  }
}
