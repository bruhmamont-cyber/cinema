import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { config } from '../config';
import { pool, tx } from '../db';
import { sendMail } from '../mail';
import { redis } from '../redis';
import { HttpError, authOptional, limit, requireAuth, revokeSessions, signToken, wrap } from '../http';

export const auth = Router();

const publicUser = (u: any) => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, hasPassword: !!u.password_hash });
const session = async (u: any) => ({ token: await signToken({ id: u.id, role: u.role }), user: publicUser(u) });

auth.get('/auth/providers', (_req, res) => {
  res.json({
    sms: true,
    demo: config.demoLogins, // кнопки быстрого входа — только если явно включены (локально) входа демо-аккаунтами
    telegram: process.env.TELEGRAM_BOT_USERNAME ? { bot: process.env.TELEGRAM_BOT_USERNAME } : null,
    google: process.env.GOOGLE_CLIENT_ID ? { clientId: process.env.GOOGLE_CLIENT_ID } : null,
  });
});

auth.post('/auth/register', limit('register', 10, 600), wrap(async (req, res) => {
  const b = z.object({
    email: z.string().email().max(200), password: z.string().min(8).max(100), name: z.string().trim().max(80).default(''),
  }).parse(req.body);
  const email = b.email.toLowerCase();
  const hash = await bcrypt.hash(b.password, 11);
  try {
    const { rows } = await pool.query('INSERT INTO users (email, password_hash, name) VALUES ($1,$2,$3) RETURNING *', [email, hash, b.name]);
    res.status(201).json(await session(rows[0]));
  } catch (e: any) {
    if (e.code === '23505') throw new HttpError(409, 'Этот email уже зарегистрирован');
    throw e;
  }
}));

const DUMMY_HASH = bcrypt.hashSync('dummy-password', 11);

auth.post('/auth/login', limit('login', 15, 600), wrap(async (req, res) => {
  const b = z.object({ email: z.string().email(), password: z.string().min(1).max(100) }).parse(req.body);
  const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [b.email.toLowerCase()]);
  const u = rows[0];
  const ok = await bcrypt.compare(b.password, u?.password_hash ?? DUMMY_HASH); // одинаковое время для несуществующих
  if (!u || !u.password_hash || !ok) throw new HttpError(401, 'Неверный email или пароль');
  res.json(await session(u));
}));

// ───────── SMS OTP ─────────

const normPhone = (p: string) => {
  const d = p.replace(/[^\d]/g, '');
  const n = d.length === 10 ? '7' + d : d.startsWith('8') && d.length === 11 ? '7' + d.slice(1) : d;
  if (!/^\d{11,15}$/.test(n)) throw new HttpError(400, 'Некорректный номер телефона');
  return '+' + n;
};

async function sendSms(phone: string, text: string) {
  const url = process.env.SMS_GATEWAY_URL;
  if (!url) {
    if (!config.demo) throw new HttpError(503, 'SMS-шлюз не настроен');
    console.log(`[sms:dev] ${phone}: ${text}`);
    return;
  }
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.SMS_GATEWAY_TOKEN ?? ''}` },
    body: JSON.stringify({ to: phone, text }),
  });
  if (!r.ok) throw new HttpError(502, 'Не удалось отправить SMS');
}

auth.post('/auth/otp/request', limit('otp-req', 5, 600), wrap(async (req, res) => {
  const phone = normPhone(z.object({ phone: z.string().min(10).max(20) }).parse(req.body).phone);
  if (await redis.get(`otp-cooldown:${phone}`)) throw new HttpError(429, 'Код уже отправлен, подождите минуту');
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await sendSms(phone, `Код входа: ${code}`);
  await redis.set(`otp:${phone}`, createHash('sha256').update(code).digest('hex'), 'EX', 300);
  await redis.set(`otp-cooldown:${phone}`, '1', 'EX', 60);
  await redis.del(`otp-tries:${phone}`);
  // В режиме разработки код возвращается в ответе, чтобы можно было войти без SMS-шлюза
  res.json({ sent: true, ...(config.demo ? { devCode: code } : {}) });
}));

auth.post('/auth/otp/verify', limit('otp-verify', 20, 600), wrap(async (req, res) => {
  const b = z.object({ phone: z.string().min(10).max(20), code: z.string().regex(/^\d{6}$/) }).parse(req.body);
  const phone = normPhone(b.phone);
  const tries = await redis.incr(`otp-tries:${phone}`);
  await redis.expire(`otp-tries:${phone}`, 300);
  if (tries > 5) throw new HttpError(429, 'Слишком много попыток, запросите новый код');
  const stored = await redis.get(`otp:${phone}`);
  const given = createHash('sha256').update(b.code).digest('hex');
  if (!stored || !timingSafeEqual(Buffer.from(stored), Buffer.from(given))) throw new HttpError(401, 'Неверный или просроченный код');
  await redis.del(`otp:${phone}`);
  const found = await pool.query('SELECT * FROM users WHERE phone = $1', [phone]);
  const u = found.rows[0] ?? (await pool.query('INSERT INTO users (phone) VALUES ($1) RETURNING *', [phone])).rows[0];
  res.json(await session(u));
}));

// ───────── OAuth ─────────

async function oauthUser(provider: string, uid: string, profile: { email?: string; name?: string }) {
  const linked = await pool.query('SELECT u.* FROM oauth_accounts o JOIN users u ON u.id = o.user_id WHERE o.provider = $1 AND o.uid = $2', [provider, uid]);
  if (linked.rows[0]) return linked.rows[0];
  let u = profile.email ? (await pool.query('SELECT * FROM users WHERE email = $1', [profile.email.toLowerCase()])).rows[0] : null;
  if (!u) u = (await pool.query('INSERT INTO users (email, name) VALUES ($1,$2) RETURNING *', [profile.email?.toLowerCase() ?? null, profile.name ?? ''])).rows[0];
  await pool.query('INSERT INTO oauth_accounts (provider, uid, user_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [provider, uid, u.id]);
  return u;
}

auth.post('/auth/google', limit('google', 20, 600), wrap(async (req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) throw new HttpError(501, 'Вход через Google не настроен (GOOGLE_CLIENT_ID)');
  const { idToken } = z.object({ idToken: z.string().min(20) }).parse(req.body);
  const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
  if (!r.ok) throw new HttpError(401, 'Недействительный токен Google');
  const t: any = await r.json();
  if (t.aud !== clientId || t.email_verified !== 'true') throw new HttpError(401, 'Недействительный токен Google');
  res.json(await session(await oauthUser('google', t.sub, { email: t.email, name: t.name })));
}));

/** Telegram Login Widget: проверка подписи по токену бота */
auth.post('/auth/telegram', limit('telegram', 20, 600), wrap(async (req, res) => {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new HttpError(501, 'Вход через Telegram не настроен (TELEGRAM_BOT_TOKEN)');
  const d = z.record(z.string(), z.union([z.string(), z.number()])).parse(req.body);
  const { hash, ...rest } = d as Record<string, string | number>;
  const check = Object.keys(rest).sort().map((k) => `${k}=${rest[k]}`).join('\n');
  const secret = createHash('sha256').update(token).digest();
  const sig = createHmac('sha256', secret).update(check).digest('hex');
  if (typeof hash !== 'string' || hash.length !== sig.length || !timingSafeEqual(Buffer.from(hash), Buffer.from(sig))) throw new HttpError(401, 'Подпись Telegram неверна');
  if (Date.now() / 1000 - Number(rest.auth_date) > 86400) throw new HttpError(401, 'Данные Telegram устарели');
  const name = [rest.first_name, rest.last_name].filter(Boolean).join(' ');
  res.json(await session(await oauthUser('telegram', String(rest.id), { name })));
}));

auth.get('/me', authOptional, requireAuth, wrap(async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM users WHERE id = $1', [req.user!.id]);
  if (!rows[0]) throw new HttpError(401, 'Пользователь не найден');
  res.json(publicUser(rows[0]));
}));

auth.patch('/me', authOptional, requireAuth, wrap(async (req, res) => {
  const b = z.object({ name: z.string().trim().max(80) }).parse(req.body);
  const { rows } = await pool.query('UPDATE users SET name = $2 WHERE id = $1 RETURNING *', [req.user!.id, b.name]);
  res.json(publicUser(rows[0]));
}));

// ───────── Восстановление пароля ─────────
// Схема: пользователь вводит email → получает письмо со ссылкой с одноразовым токеном (живёт 30 минут)
// → задаёт новый пароль. В базе лежит только SHA-256 токена, поэтому утечка таблицы не даёт доступа к аккаунтам.
// Ответ /auth/forgot одинаков для существующих и несуществующих email — так нельзя перебором узнать, кто зарегистрирован.

const RESET_TTL_MIN = 30;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

auth.post('/auth/forgot', limit('forgot', 10, 900), wrap(async (req, res) => {
  const { email: raw } = z.object({ email: z.string().email().max(200) }).parse(req.body);
  const email = raw.toLowerCase();
  const reply: { ok: true; message: string; devLink?: string } = {
    ok: true, message: 'Если такой email зарегистрирован, мы отправили на него ссылку для сброса пароля.',
  };
  // не чаще одного письма в минуту на адрес
  const fresh = await redis.set(`forgot-cooldown:${email}`, '1', 'EX', 60, 'NX');
  if (fresh !== 'OK') return void res.json(reply);

  const { rows } = await pool.query('SELECT id, name FROM users WHERE email = $1', [email]);
  const u = rows[0];
  if (!u) return void res.json(reply);

  const token = randomBytes(32).toString('base64url');
  await tx(async (c) => {
    await c.query('UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [u.id]); // старые ссылки гасим
    await c.query(`INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1,$2, now() + ($3 || ' minutes')::interval)`, [u.id, sha(token), String(RESET_TTL_MIN)]);
  });
  const link = `${config.webOrigins[0]}/reset?token=${token}`;
  await sendMail({
    to: email,
    subject: 'Сброс пароля — КиноЗал',
    text: `Здравствуйте${u.name ? ', ' + u.name : ''}!\n\nМы получили запрос на сброс пароля. Перейдите по ссылке, чтобы задать новый (действует ${RESET_TTL_MIN} минут):\n${link}\n\nЕсли это были не вы — просто проигнорируйте письмо, пароль не изменится.`,
  });
  if (config.demo) reply.devLink = link; // в демо-режиме почта не уходит наружу — отдаём ссылку, чтобы можно было проверить
  res.json(reply);
}));

async function findReset(token: string) {
  const { rows } = await pool.query(
    `SELECT pr.id, pr.user_id, u.email FROM password_resets pr JOIN users u ON u.id = pr.user_id
      WHERE pr.token_hash = $1 AND pr.used_at IS NULL AND pr.expires_at > now()`, [sha(token)]);
  return rows[0] as { id: number; user_id: string; email: string } | undefined;
}

auth.get('/auth/reset/check', limit('reset-check', 30, 600), wrap(async (req, res) => {
  const token = z.string().min(20).max(200).parse(req.query.token);
  const r = await findReset(token);
  res.json({ valid: !!r });
}));

auth.post('/auth/reset', limit('reset', 10, 600), wrap(async (req, res) => {
  const b = z.object({ token: z.string().min(20).max(200), password: z.string().min(8, 'Пароль — минимум 8 символов').max(100) }).parse(req.body);
  const r = await findReset(b.token);
  if (!r) throw new HttpError(400, 'Ссылка недействительна или устарела. Запросите сброс заново.');
  const hash = await bcrypt.hash(b.password, 11);
  const user = await tx(async (c) => {
    const used = await c.query('UPDATE password_resets SET used_at = now() WHERE id = $1 AND used_at IS NULL RETURNING id', [r.id]);
    if (!used.rows[0]) throw new HttpError(400, 'Ссылка уже использована'); // защита от гонки: двойной клик / два запроса
    await c.query('UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [r.user_id]);
    const { rows } = await c.query('UPDATE users SET password_hash = $2 WHERE id = $1 RETURNING *', [r.user_id, hash]);
    return rows[0];
  });
  await redis.del(`forgot-cooldown:${r.email}`);
  await revokeSessions(user.id); // выходим со всех устройств, старые токены недействительны
  void sendMail({ to: r.email, subject: 'Пароль изменён — КиноЗал', text: 'Пароль от вашего аккаунта только что был изменён. Если это были не вы — немедленно запросите сброс пароля ещё раз.' }).catch(() => {});
  res.json(await session(user)); // сразу входим в аккаунт
}));

// Смена пароля из кабинета. Пользователь, вошедший по SMS/Telegram (пароля ещё нет), может задать его без «текущего».
auth.post('/me/password', authOptional, requireAuth, limit('pw-change', 10, 600), wrap(async (req, res) => {
  const b = z.object({ current: z.string().max(100).optional(), password: z.string().min(8, 'Пароль — минимум 8 символов').max(100) }).parse(req.body);
  const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user!.id]);
  if (!rows[0]) throw new HttpError(401, 'Пользователь не найден');
  if (rows[0].password_hash) {
    if (!b.current) throw new HttpError(400, 'Введите текущий пароль');
    if (!(await bcrypt.compare(b.current, rows[0].password_hash))) throw new HttpError(400, 'Текущий пароль неверен');
    if (await bcrypt.compare(b.password, rows[0].password_hash)) throw new HttpError(400, 'Новый пароль совпадает с текущим');
  }
  const upd = await pool.query('UPDATE users SET password_hash = $2 WHERE id = $1 RETURNING *', [req.user!.id, await bcrypt.hash(b.password, 11)]);
  await revokeSessions(req.user!.id); // другие устройства выйдут, это — получает новый токен
  const u = upd.rows[0];
  if (u.email) void sendMail({ to: u.email, subject: 'Пароль изменён — КиноЗал', text: 'Пароль от вашего аккаунта только что был изменён в личном кабинете. Если это были не вы, срочно воспользуйтесь восстановлением пароля.' }).catch(() => {});
  res.json({ ok: true, ...(await session(u)) });
}));
