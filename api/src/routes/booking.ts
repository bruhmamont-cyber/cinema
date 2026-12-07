import { createHmac, timingSafeEqual } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { config } from '../config';
import { pool } from '../db';
import { HttpError, authOptional, limit, requireAuth, wrap } from '../http';
import { remainingSec, setHolds } from '../holds';
import { createOrder, evalPromo, finalizePayment, newPaymentRef, refundOrder } from '../orders';
import { buildTicketsPdf, qrDataUrl } from '../ticketfiles';
import { tierFor, TIERS } from '../loyalty';

export const booking = Router();

const sessionId = z.string().min(8).max(64).regex(/^[\w-]+$/);

/** Выбор мест: полный набор мест сессии (добавляет новые, снимает лишние) */
booking.put('/shows/:id/holds', limit('holds', 120, 60), wrap(async (req, res) => {
  const b = z.object({ sessionId, seatIds: z.array(z.number().int()).max(config.maxSeatsPerOrder) }).parse(req.body);
  const r = await setHolds(Number(req.params.id), b.sessionId, b.seatIds);
  res.json(r);
}));

booking.get('/shows/:id/holds', wrap(async (req, res) => {
  const sid = sessionId.parse(req.query.sessionId);
  res.json({ remainingSec: await remainingSec(Number(req.params.id), sid) });
}));

booking.post('/promocodes/validate', limit('promo', 30, 60), wrap(async (req, res) => {
  const b = z.object({ code: z.string().min(1).max(40), subtotal: z.number().int().min(0) }).parse(req.body);
  const r = await evalPromo(b.code, b.subtotal);
  res.json({ discount: r.discount });
}));

booking.post('/orders', limit('orders', 30, 60), authOptional, wrap(async (req, res) => {
  const b = z.object({
    showId: z.number().int(), sessionId, seatIds: z.array(z.number().int()).min(1),
    email: z.string().email().optional(), promo: z.string().max(40).optional(), useBonus: z.number().int().min(0).optional(),
  }).parse(req.body);
  let email = b.email;
  if (req.user) {
    const u = await pool.query('SELECT email FROM users WHERE id = $1', [req.user.id]);
    email = email ?? u.rows[0]?.email ?? undefined;
  }
  if (!email) throw new HttpError(400, 'Укажите email для получения билетов');
  const o = await createOrder({ ...b, email, userId: req.user?.id });
  res.status(201).json({ ...o, payUrl: `/pay/${o.id}?t=${o.token}` });
}));

/** Заказ доступен владельцу (JWT) или по секретному токену из ссылки */
async function orderFor(req: Request, id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new HttpError(404, 'Заказ не найден');
  const { rows } = await pool.query('SELECT * FROM orders WHERE id = $1', [id]);
  const o = rows[0];
  if (!o) throw new HttpError(404, 'Заказ не найден');
  const t = String(req.query.t ?? req.headers['x-order-token'] ?? '');
  const tokenOk = t.length > 0 && t.length === o.access_token.length && timingSafeEqual(Buffer.from(t), Buffer.from(o.access_token));
  const owner = !!req.user && o.user_id === req.user.id;
  if (!tokenOk && !owner) throw new HttpError(403, 'Нет доступа к заказу');
  return o;
}

async function orderView(o: any) {
  const [show, tickets] = await Promise.all([
    pool.query(
      `SELECT sh.id, sh.starts_at AS "startsAt", sh.format, h.name AS hall, m.title, m.slug, m.poster_url AS "posterUrl",
              m.accent, m.accent2, m.age_rating AS "ageRating"
         FROM shows sh JOIN halls h ON h.id = sh.hall_id JOIN movies m ON m.id = sh.movie_id WHERE sh.id = $1`, [o.show_id]),
    pool.query(
      `SELECT t.id, t.price, t.status, t.short_code AS "shortCode", s.row_label AS row, s.number, s.category
         FROM tickets t JOIN seats s ON s.id = t.seat_id WHERE t.order_id = $1 ORDER BY s.row_label, s.number`, [o.id]),
  ]);
  const seats = o.status === 'pending'
    ? (await pool.query('SELECT id, row_label AS row, number, category FROM seats WHERE id = ANY($1::int[]) ORDER BY row_label, number', [o.seat_ids])).rows
    : undefined;
  return {
    id: o.id, status: o.status, email: o.email, subtotal: o.subtotal, discount: o.discount, bonusUsed: o.bonus_used, total: o.total,
    expiresAt: o.expires_at, paidAt: o.paid_at, show: show.rows[0], tickets: tickets.rows, seats, currency: config.currency,
  };
}

booking.get('/orders/:id', authOptional, wrap(async (req, res) => {
  res.json(await orderView(await orderFor(req, req.params.id)));
}));

booking.get('/orders/:id/pdf', authOptional, wrap(async (req, res) => {
  const o = await orderFor(req, req.params.id);
  if (o.status !== 'paid' && o.status !== 'refunded') throw new HttpError(409, 'Заказ не оплачен');
  const pdf = await buildTicketsPdf(o.id);
  res.type('application/pdf').set('Content-Disposition', `attachment; filename="tickets-${o.id.slice(0, 8)}.pdf"`).send(pdf);
}));

/** Динамический QR: клиент запрашивает новый каждые ~25 секунд */
booking.get('/tickets/:id/qr', authOptional, wrap(async (req, res) => {
  const { rows } = await pool.query('SELECT order_id, status FROM tickets WHERE id = $1', [req.params.id]);
  if (!rows[0]) throw new HttpError(404, 'Билет не найден');
  await orderFor(req, rows[0].order_id);
  if (rows[0].status !== 'valid') throw new HttpError(409, rows[0].status === 'used' ? 'Билет уже использован' : 'Билет возвращён');
  res.set('Cache-Control', 'no-store').json(await qrDataUrl(req.params.id));
}));

booking.post('/orders/:id/refund', authOptional, wrap(async (req, res) => {
  const o = await orderFor(req, req.params.id);
  res.json(await refundOrder(o.id));
}));

// ───────── Оплата ─────────

/** Webhook эквайринга: подпись HMAC-SHA256 от тела запроса, повторы безопасны */
booking.post('/payments/webhook', wrap(async (req, res) => {
  const sig = String(req.headers['x-signature'] ?? '');
  const expect = createHmac('sha256', config.webhookSecret).update(req.rawBody ?? Buffer.alloc(0)).digest('hex');
  if (sig.length !== expect.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) throw new HttpError(401, 'Неверная подпись');
  const b = z.object({ orderId: z.string().uuid(), paymentRef: z.string().min(4).max(100), status: z.enum(['success', 'fail']) }).parse(req.body);
  res.json({ result: await finalizePayment(b.orderId, b.paymentRef, b.status) });
}));

/**
 * Тестовая оплата: пока не подключён реальный эквайринг (Kaspi/CloudPayments/Stripe), страница /pay/:id
 * имитирует платёжную форму и вызывает ту же функцию, что и webhook. В production отключена (MOCK_PAYMENTS=0).
 */
booking.post('/payments/mock/:orderId', limit('mockpay', 30, 60), authOptional, wrap(async (req, res) => {
  if (!config.mockPayments) throw new HttpError(404, 'Не найдено');
  const o = await orderFor(req, req.params.orderId);
  const b = z.object({ result: z.enum(['success', 'fail']) }).parse(req.body);
  if (o.status === 'pending' && new Date(o.expires_at) < new Date()) throw new HttpError(409, 'Время оплаты истекло', 'order_expired');
  const ref = b.result === 'success' ? `mock_${o.id}` : newPaymentRef();
  const result = await finalizePayment(o.id, ref, b.result);
  res.json({ result });
}));

// ───────── Личный кабинет ─────────

booking.get('/me/orders', authOptional, requireAuth, wrap(async (req, res) => {
  const { rows } = await pool.query(`SELECT id, access_token FROM orders WHERE user_id = $1 AND status IN ('paid','refunded') ORDER BY created_at DESC LIMIT 100`, [req.user!.id]);
  const out = [];
  for (const r of rows) out.push(await orderView({ ...(await pool.query('SELECT * FROM orders WHERE id = $1', [r.id])).rows[0] }));
  res.json(out);
}));

booking.get('/me/loyalty', authOptional, requireAuth, wrap(async (req, res) => {
  const [u, spent, tx] = await Promise.all([
    pool.query('SELECT loyalty_points FROM users WHERE id = $1', [req.user!.id]),
    pool.query(`SELECT COALESCE(sum(total),0)::int AS s FROM orders WHERE user_id = $1 AND status = 'paid'`, [req.user!.id]),
    pool.query('SELECT delta, reason, created_at AS "createdAt" FROM loyalty_transactions WHERE user_id = $1 ORDER BY id DESC LIMIT 50', [req.user!.id]),
  ]);
  res.json({ points: u.rows[0].loyalty_points, spent: spent.rows[0].s, tier: tierFor(spent.rows[0].s), tiers: TIERS, history: tx.rows });
}));
