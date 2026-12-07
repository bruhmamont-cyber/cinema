import { randomBytes, randomUUID } from 'node:crypto';
import { config } from './config';
import { pool, tx } from './db';
import { HttpError } from './http';
import { extendForPayment, heldBy, markSold, releaseSession, unmarkSold } from './holds';
import { emitSeats } from './realtime';
import { shortCode } from './tokens';
import { tierFor } from './loyalty';
import { sendMail } from './mail';
import { buildTicketsPdf } from './ticketfiles';

export type OrderInput = {
  showId: number;
  sessionId: string;
  seatIds: number[];
  email: string;
  userId?: string;
  promo?: string;
  useBonus?: number;
};

/** Проверка промокода: возвращает скидку в ₸ и id промокода */
export async function evalPromo(code: string | undefined, subtotal: number, db: { query: any } = pool) {
  if (!code) return { discount: 0, promoId: null as number | null };
  const { rows } = await db.query(
    `SELECT * FROM promocodes WHERE upper(code) = upper($1) AND is_active
        AND (valid_from IS NULL OR valid_from <= now()) AND (valid_to IS NULL OR valid_to >= now())
        AND (usage_limit IS NULL OR used_count < usage_limit)`,
    [code.trim()],
  );
  const p = rows[0];
  if (!p) throw new HttpError(400, 'Промокод недействителен', 'bad_promo');
  const raw = p.type === 'percent' ? Math.floor((subtotal * Math.min(p.value, 100)) / 100) : p.value;
  return { discount: Math.min(raw, subtotal), promoId: p.id as number };
}

export async function createOrder(i: OrderInput) {
  const held = await heldBy(i.showId, i.sessionId);
  const want = [...new Set(i.seatIds)].sort((a, b) => a - b);
  if (!want.length) throw new HttpError(400, 'Выберите места');
  if (want.length > config.maxSeatsPerOrder) throw new HttpError(400, `Не более ${config.maxSeatsPerOrder} мест за заказ`);
  if (want.some((id) => !held.includes(id))) {
    throw new HttpError(409, 'Время брони истекло или места заняты — выберите места заново', 'hold_expired');
  }

  const { rows: seatRows } = await pool.query(
    `SELECT s.id, s.category, sp.price FROM seats s
       JOIN shows sh ON sh.hall_id = s.hall_id
       JOIN show_prices sp ON sp.show_id = sh.id AND sp.category = s.category
      WHERE sh.id = $1 AND s.id = ANY($2::int[]) AND sh.status = 'scheduled' AND sh.starts_at > now()`,
    [i.showId, want],
  );
  if (seatRows.length !== want.length) throw new HttpError(400, 'Сеанс недоступен');
  const subtotal = seatRows.reduce((s: number, r: any) => s + r.price, 0);

  const { discount, promoId } = await evalPromo(i.promo, subtotal);

  let bonus = 0;
  if (i.useBonus && i.useBonus > 0) {
    if (!i.userId) throw new HttpError(401, 'Бонусы доступны после входа');
    const { rows } = await pool.query('SELECT loyalty_points FROM users WHERE id = $1', [i.userId]);
    const balance = rows[0]?.loyalty_points ?? 0;
    // бонусами можно оплатить не более 50% суммы после скидки
    bonus = Math.max(0, Math.min(Math.floor(i.useBonus), balance, Math.floor((subtotal - discount) * 0.5)));
  }
  const total = subtotal - discount - bonus;

  const payWindow = 10 * 60;
  await extendForPayment(i.showId, i.sessionId, want, payWindow);
  const token = randomBytes(24).toString('base64url');
  const { rows } = await pool.query(
    `INSERT INTO orders (user_id, email, show_id, seat_ids, session_id, subtotal, discount, bonus_used, total, promo_id,
                         access_token, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, now() + make_interval(secs => $12)) RETURNING id, expires_at`,
    [i.userId ?? null, i.email.toLowerCase(), i.showId, want, i.sessionId, subtotal, discount, bonus, total, promoId, token, payWindow],
  );
  return { id: rows[0].id as string, token, subtotal, discount, bonus, total, expiresAt: rows[0].expires_at as Date };
}

/**
 * Идемпотентная фиксация оплаты. Вызывается из webhook'а эквайринга (или мок-страницы).
 * Повторный вызов с тем же paymentRef ничего не меняет.
 */
export async function finalizePayment(orderId: string, paymentRef: string, status: 'success' | 'fail') {
  type Out = { result: 'paid' | 'already' | 'failed' | 'needs_refund'; showId?: number; seatIds?: number[] };
  const mark: { v: { showId: number; seatIds: number[] } | null } = { v: null };
  let out: Out;
  try {
    out = await runFinalize();
  } catch (e) {
    // транзакция откатилась после пометки SOLD в Redis — возвращаем места в продажу
    if (mark.v) {
      await unmarkSold(mark.v.showId, mark.v.seatIds);
      emitSeats(mark.v.showId, 'released', mark.v.seatIds);
    }
    throw e;
  }

  function runFinalize(): Promise<Out> {
    return tx(async (c): Promise<Out> => {
    const seen = await c.query('INSERT INTO payment_events (payment_ref, order_id, status) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [
      paymentRef, orderId, status,
    ]);
    if (!seen.rowCount) return { result: 'already' as const };

    const { rows } = await c.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId]);
    const o = rows[0];
    if (!o) throw new HttpError(404, 'Заказ не найден');
    if (o.status === 'paid') return { result: 'already' as const };

    if (status === 'fail') {
      await c.query(`UPDATE orders SET status = 'failed' WHERE id = $1 AND status = 'pending'`, [orderId]);
      return { result: 'failed' as const, showId: o.show_id, seatIds: o.seat_ids };
    }

    // Деньги пришли, но заказ уже отменён/просрочен — места могли уйти другому: помечаем на возврат
    if (o.status !== 'pending') return { result: 'needs_refund' as const };

    const ok = await markSold(o.show_id, o.session_id, o.seat_ids);
    if (ok) mark.v = { showId: o.show_id, seatIds: o.seat_ids };
    if (!ok) {
      await c.query(`UPDATE orders SET status = 'failed' WHERE id = $1`, [orderId]);
      return { result: 'needs_refund' as const };
    }

    try {
      const { rows: prices } = await c.query(
        `SELECT s.id, sp.price FROM seats s JOIN shows sh ON sh.hall_id = s.hall_id
           JOIN show_prices sp ON sp.show_id = sh.id AND sp.category = s.category
          WHERE sh.id = $1 AND s.id = ANY($2::int[])`,
        [o.show_id, o.seat_ids],
      );
      // скидка и бонусы распределяются по билетам пропорционально, остаток — на первый билет
      const base = prices.reduce((s: number, r: any) => s + r.price, 0);
      const off = o.discount + o.bonus_used;
      let left = off;
      const per = prices.map((r: any) => {
        const d = Math.floor((off * r.price) / base);
        left -= d;
        return { seatId: r.id as number, price: r.price - d };
      });
      per[0].price -= left;

      await c.query('SAVEPOINT tickets');
      for (const p of per) {
        await c.query('INSERT INTO tickets (order_id, show_id, seat_id, price, short_code) VALUES ($1,$2,$3,$4,$5)', [
          orderId, o.show_id, p.seatId, p.price, shortCode(),
        ]);
      }
    } catch (e: any) {
      // уникальный индекс не дал продать место дважды — страховка на случай сбоя Redis
      if (e?.code === '23505') {
        await c.query('ROLLBACK TO SAVEPOINT tickets').catch(() => {});
        await c.query(`UPDATE orders SET status = 'failed' WHERE id = $1`, [orderId]);
        return { result: 'needs_refund' as const };
      }
      throw e;
    }

    await c.query(`UPDATE orders SET status = 'paid', paid_at = now(), payment_ref = $2 WHERE id = $1`, [orderId, paymentRef]);
    if (o.promo_id) await c.query('UPDATE promocodes SET used_count = used_count + 1 WHERE id = $1', [o.promo_id]);

    if (o.user_id) {
      if (o.bonus_used > 0) {
        const r = await c.query('UPDATE users SET loyalty_points = loyalty_points - $2 WHERE id = $1 AND loyalty_points >= $2', [o.user_id, o.bonus_used]);
        if (!r.rowCount) throw new HttpError(409, 'Недостаточно бонусов');
        await c.query(`INSERT INTO loyalty_transactions (user_id, order_id, delta, reason) VALUES ($1,$2,$3,'Оплата бонусами')`, [o.user_id, orderId, -o.bonus_used]);
      }
      const spent = await c.query(
        `SELECT COALESCE(sum(total),0)::int AS s FROM orders WHERE user_id = $1 AND status = 'paid' AND id <> $2`, [o.user_id, orderId],
      );
      const earn = Math.floor((o.total * tierFor(spent.rows[0].s).cashback) / 100);
      if (earn > 0) {
        await c.query('UPDATE users SET loyalty_points = loyalty_points + $2 WHERE id = $1', [o.user_id, earn]);
        await c.query(`INSERT INTO loyalty_transactions (user_id, order_id, delta, reason) VALUES ($1,$2,$3,'Кешбэк за покупку')`, [o.user_id, orderId, earn]);
      }
    }
    return { result: 'paid' as const, showId: o.show_id, seatIds: o.seat_ids };
    });
  }

  if (out.result === 'paid') {
    emitSeats(out.showId!, 'sold', out.seatIds!);
    void deliverTickets(orderId).catch((e) => console.error('mail failed', e));
  } else if (out.result === 'failed') {
    const { rows } = await pool.query('SELECT session_id FROM orders WHERE id = $1', [orderId]);
    await releaseSession(out.showId!, rows[0].session_id, out.seatIds!);
  } else if (out.result === 'needs_refund') {
    console.warn(`[payments] заказ ${orderId} оплачен ${paymentRef}, но места недоступны — требуется возврат`);
    await pool.query(
      `INSERT INTO outbox (kind, to_addr, subject, body) VALUES ('refund-needed','admin','Нужен возврат', $1)`,
      [`Заказ ${orderId}, платёж ${paymentRef}: места недоступны, сделайте возврат`],
    );
  }
  return out.result;
}

export async function deliverTickets(orderId: string) {
  const { rows } = await pool.query(
    `SELECT o.email, m.title, sh.starts_at, h.name AS hall FROM orders o
       JOIN shows sh ON sh.id = o.show_id JOIN movies m ON m.id = sh.movie_id JOIN halls h ON h.id = sh.hall_id
      WHERE o.id = $1`, [orderId],
  );
  const o = rows[0];
  if (!o) return;
  const pdf = await buildTicketsPdf(orderId);
  const when = new Intl.DateTimeFormat('ru-RU', { timeZone: config.timezone, dateStyle: 'long', timeStyle: 'short' }).format(o.starts_at);
  await sendMail({
    to: o.email,
    subject: `Ваши билеты: ${o.title}, ${when}`,
    text: `Спасибо за покупку!\n\n${o.title}\n${when}, ${o.hall}\n\nБилеты во вложении (PDF). Покажите QR-код на входе.`,
    attachments: [{ filename: 'tickets.pdf', content: pdf, contentType: 'application/pdf' }],
  });
}

/** Просроченные неоплаченные заказы → cancelled, места освобождаются */
export async function expirePending() {
  const { rows } = await pool.query(
    `UPDATE orders SET status = 'cancelled' WHERE status = 'pending' AND expires_at < now()
       RETURNING show_id, seat_ids, session_id`,
  );
  for (const r of rows) await releaseSession(r.show_id, r.session_id, r.seat_ids);
  return rows.length;
}

/** Возврат: все действующие билеты заказа, пока до начала сеанса больше refundCutoffMin */
export async function refundOrder(orderId: string) {
  const res = await tx(async (c) => {
    const { rows } = await c.query(
      `SELECT o.*, sh.starts_at FROM orders o JOIN shows sh ON sh.id = o.show_id WHERE o.id = $1 FOR UPDATE OF o`, [orderId],
    );
    const o = rows[0];
    if (!o || o.status !== 'paid') throw new HttpError(400, 'Заказ нельзя вернуть');
    const used = await c.query(`SELECT 1 FROM tickets WHERE order_id = $1 AND status = 'used' LIMIT 1`, [orderId]);
    if (used.rowCount) throw new HttpError(400, 'Часть билетов уже использована');
    const minsLeft = (new Date(o.starts_at).getTime() - Date.now()) / 60000;
    if (minsLeft < config.refundCutoffMin) {
      throw new HttpError(400, `Возврат возможен не позднее чем за ${config.refundCutoffMin / 60} ч до сеанса`, 'refund_closed');
    }
    await c.query(`UPDATE tickets SET status = 'refunded' WHERE order_id = $1 AND status = 'valid'`, [orderId]);
    await c.query(`UPDATE orders SET status = 'refunded' WHERE id = $1`, [orderId]);
    if (o.user_id) {
      // возвращаем потраченные бонусы и отзываем начисленный кешбэк (не ниже нуля)
      const earned = await c.query(`SELECT COALESCE(sum(delta),0)::int AS d FROM loyalty_transactions WHERE order_id = $1 AND reason = 'Кешбэк за покупку'`, [orderId]);
      const delta = o.bonus_used - earned.rows[0].d;
      if (delta !== 0) {
        await c.query('UPDATE users SET loyalty_points = GREATEST(0, loyalty_points + $2) WHERE id = $1', [o.user_id, delta]);
        await c.query(`INSERT INTO loyalty_transactions (user_id, order_id, delta, reason) VALUES ($1,$2,$3,'Возврат заказа')`, [o.user_id, orderId, delta]);
      }
    }
    if (o.promo_id) await c.query('UPDATE promocodes SET used_count = GREATEST(0, used_count - 1) WHERE id = $1', [o.promo_id]);
    return { showId: o.show_id as number, seatIds: o.seat_ids as number[], amount: o.total as number };
  });
  // в Redis место освобождается только после того, как билет вернулся в БД
  await unmarkSold(res.showId, res.seatIds);
  emitSeats(res.showId, 'released', res.seatIds);
  return { refunded: res.amount };
}

export const newPaymentRef = () => `pay_${randomUUID()}`;
