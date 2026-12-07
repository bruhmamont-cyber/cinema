const env = process.env;
const prod = env.NODE_ENV === 'production';

function secret(name: string, dev: string): string {
  const v = env[name];
  if (v) return v;
  if (prod) throw new Error(`Переменная окружения ${name} обязательна в production`);
  return dev;
}

export const config = {
  prod,
  /** Демо-режим: показывать SMS-коды и ссылки сброса пароля прямо на сайте (почта/SMS-шлюз не нужны). В боевом режиме выключен. */
  demo: !prod || env.DEMO_MODE === '1',
  /** Кнопки быстрого входа (админ/зритель/контролёр) на странице входа: только для локальной разработки, на публичном сайте выключены */
  demoLogins: env.DEMO_LOGINS ? env.DEMO_LOGINS === '1' : !prod,
  port: Number(env.PORT ?? 4000),
  databaseUrl: env.DATABASE_URL ?? 'postgres://cinema:cinema@localhost:5432/cinema',
  redisUrl: env.REDIS_URL ?? 'redis://localhost:6379',
  webOrigin: env.WEB_ORIGIN ?? 'http://localhost:3000',
  /** Можно перечислить несколько адресов сайта через запятую (например, основной и превью Vercel) */
  webOrigins: (env.WEB_ORIGIN ?? 'http://localhost:3000').split(',').map((x) => x.trim().replace(/\/$/, '')).filter(Boolean),
  autoSeed: env.AUTO_SEED === '1',
  jwtSecret: secret('JWT_SECRET', 'dev-jwt-secret-change-me'),
  ticketSecret: secret('TICKET_SECRET', 'dev-ticket-secret-change-me'),
  webhookSecret: secret('PAYMENT_WEBHOOK_SECRET', 'dev-webhook-secret-change-me'),
  /** Пока не подключён реальный эквайринг, работает тестовая платёжная страница */
  mockPayments: env.MOCK_PAYMENTS ? env.MOCK_PAYMENTS === '1' : !prod,
  holdTtlSec: 10 * 60,
  holdMaxSec: 15 * 60,
  maxSeatsPerOrder: 8,
  refundCutoffMin: Number(env.REFUND_CUTOFF_MIN ?? 120),
  currency: '₸',
  timezone: 'Asia/Almaty',
  cleaningBufferMin: 20,
};
